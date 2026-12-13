const crypto = require("crypto");
const express = require("express");

const API_SCOPES = Object.freeze([
    "projects:read",
    "submissions:read",
    "submissions:review",
]);
const INTEGRATION_SLUG = /^[a-z0-9][a-z0-9-]{1,48}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY_SELECT = "id,partner_id,label,integration_slug,environment,key_prefix,scopes,rate_limit_per_minute,expires_at,last_used_at,revoked_at,created_at,updated_at";
const API_ERROR_DOC = "https://xera1.xyz/docs/api/partenaires#erreurs";

function hashSecret(secret) {
    return crypto.createHash("sha256").update(secret, "utf8").digest("hex");
}

function createSecret(environment) {
    const prefixPart = crypto.randomBytes(4).toString("hex");
    const token = `xera_${environment}_${prefixPart}_${crypto.randomBytes(32).toString("base64url")}`;
    return { token, prefix: `xera_${environment}_${prefixPart}` };
}

function sendError(res, status, code, message, requestId) {
    return res.status(status).json({
        error: { code, message, request_id: requestId || null, documentation_url: API_ERROR_DOC },
    });
}

function normalizeScopes(value) {
    if (!Array.isArray(value)) return null;
    const scopes = [...new Set(value.map((item) => String(item || "").trim()))];
    if (!scopes.length || scopes.some((scope) => !API_SCOPES.includes(scope))) return null;
    return scopes;
}

function normalizeExpiry(value) {
    if (value === null || value === "") return { value: null };
    const parsed = new Date(value);
    if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= Date.now()) return null;
    return { value: parsed.toISOString() };
}

function encodeSubmissionCursor(row) {
    return Buffer.from(JSON.stringify({ submitted_at: row.submitted_at, id: row.id }), "utf8").toString("base64url");
}

function decodeSubmissionCursor(value) {
    if (!value) return null;
    if (value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value)) return undefined;
    try {
        const cursor = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
        const timestamp = String(cursor?.submitted_at || "");
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp)
            || !Number.isFinite(Date.parse(timestamp)) || !UUID.test(String(cursor?.id || ""))) return undefined;
        return { submitted_at: timestamp, id: cursor.id };
    } catch (_) {
        return undefined;
    }
}

function publicKeyRow(row) {
    if (!row) return null;
    const { key_hash: _keyHash, ...safe } = row;
    return safe;
}

function createPartnerApiRouter({ supabase }) {
    const router = express.Router();

    router.get("/health", (_req, res) => res.json({ ok: true, api: "XERA1 Partner API", version: "v1" }));
    router.get("/openapi.json", (_req, res) => {
        try {
            return res.json(require("../docs/partner-api.openapi.json"));
        } catch (_) {
            return res.status(503).json({ error: "Documentation OpenAPI indisponible." });
        }
    });

    async function authenticateApiKey(req, res, next) {
        const requestId = crypto.randomUUID();
        req.partnerRequestId = requestId;
        res.setHeader("X-Request-ID", requestId);
        res.setHeader("Cache-Control", "no-store");

        const authorization = String(req.headers.authorization || "");
        const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
        const match = token.match(/^xera_(live|test)_([a-f0-9]{8})_([A-Za-z0-9_-]{43})$/);
        if (!match) return sendError(res, 401, "API_KEY_INVALID", "Clé API absente ou invalide.", requestId);

        try {
            const prefix = `xera_${match[1]}_${match[2]}`;
            const { data: key, error } = await supabase
                .from("xera_partner_api_keys")
                .select("id,partner_id,key_hash,integration_slug,environment,scopes,rate_limit_per_minute,expires_at,revoked_at")
                .eq("key_prefix", prefix)
                .maybeSingle();
            if (error) throw error;
            if (!key || key.revoked_at || key.environment !== match[1]) {
                return sendError(res, 401, "API_KEY_INVALID", "Clé API absente ou invalide.", requestId);
            }
            const actualHash = Buffer.from(hashSecret(token), "hex");
            const expectedHash = Buffer.from(String(key.key_hash || ""), "hex");
            if (actualHash.length !== expectedHash.length || !crypto.timingSafeEqual(actualHash, expectedHash)) {
                return sendError(res, 401, "API_KEY_INVALID", "Clé API absente ou invalide.", requestId);
            }
            if (key.expires_at && Date.parse(key.expires_at) <= Date.now()) {
                return sendError(res, 401, "API_KEY_EXPIRED", "Cette clé API a expiré.", requestId);
            }
            if (key.environment !== "live") {
                return sendError(res, 403, "API_KEY_ENVIRONMENT", "Aucun environnement sandbox n'est encore raccordé à cette API.", requestId);
            }

            const { data: partner, error: partnerError } = await supabase
                .from("xera_api_partners")
                .select("id,integration_slug,status,allowed_scopes,max_rate_limit_per_minute")
                .eq("id", key.partner_id)
                .maybeSingle();
            if (partnerError) throw partnerError;
            if (!partner || partner.integration_slug !== key.integration_slug || partner.status !== "active") {
                return sendError(res, 403, "API_PARTNER_INACTIVE", "Cette intégration partenaire est suspendue ou inactive.", requestId);
            }
            if (!Array.isArray(partner.allowed_scopes)
                || (key.scopes || []).some((scope) => !partner.allowed_scopes.includes(scope))) {
                return sendError(res, 403, "API_KEY_POLICY", "Les permissions de cette clé ne respectent plus la politique du partenaire.", requestId);
            }

            const limit = Math.max(1, Math.min(
                600,
                Number(partner.max_rate_limit_per_minute) || 600,
                Number(key.rate_limit_per_minute) || 120,
            ));
            const { data: requestCount, error: rateError } = await supabase.rpc(
                "consume_xera_partner_api_rate_limit",
                { p_api_key_id: key.id, p_limit: limit },
            );
            if (rateError) throw rateError;
            const remaining = Math.max(0, limit - Number(requestCount || 0));
            res.setHeader("X-RateLimit-Limit", String(limit));
            res.setHeader("X-RateLimit-Remaining", String(remaining));
            res.setHeader("X-RateLimit-Reset", String(Math.ceil((Date.now() + (60_000 - (Date.now() % 60_000))) / 1000)));
            if (Number(requestCount) > limit) {
                res.setHeader("Retry-After", String(Math.max(1, 60 - Math.floor((Date.now() % 60_000) / 1000))));
                return sendError(res, 429, "RATE_LIMIT_EXCEEDED", "Limite de requêtes atteinte. Réessayez après le renouvellement de la fenêtre.", requestId);
            }

            req.partnerApiKey = { ...key, partner };
            void supabase
                .from("xera_partner_api_keys")
                .update({ last_used_at: new Date().toISOString() })
                .eq("id", key.id)
                .then(({ error: updateError }) => {
                    if (updateError) throw updateError;
                })
                .catch((updateError) => {
                    console.error("Partner API key usage update failed:", updateError?.code || updateError?.message || "unknown error");
                });
            return next();
        } catch (error) {
            console.error("Partner API authentication failed:", error?.code || error?.message || "unknown error");
            return sendError(res, 503, "API_UNAVAILABLE", "Le service partenaire est temporairement indisponible.", requestId);
        }
    }

    function requireScope(scope) {
        return (req, res, next) => {
            if (!req.partnerApiKey?.scopes?.includes(scope)) {
                return sendError(res, 403, "INSUFFICIENT_SCOPE", `Cette clé ne possède pas le droit ${scope}.`, req.partnerRequestId);
            }
            return next();
        };
    }

    async function listProjects(req, res) {
        const integration = req.partnerApiKey.integration_slug;
        const includeEditorialDetails = req.route?.path === "/submissions";
        const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 25));
        const status = String(req.query.status || "").trim();
        const cursor = String(req.query.cursor || "").trim();
        if (status && !includeEditorialDetails) {
            return sendError(res, 400, "STATUS_FILTER_UNSUPPORTED", "Le filtre status est disponible uniquement sur /submissions.", req.partnerRequestId);
        }
        if (status && !["submitted", "under_review", "approved", "changes_requested", "rejected", "published"].includes(status)) {
            return sendError(res, 400, "INVALID_STATUS", "Le filtre status est invalide.", req.partnerRequestId);
        }
        const decodedCursor = decodeSubmissionCursor(cursor);
        if (cursor && !decodedCursor) {
            return sendError(res, 400, "INVALID_CURSOR", "Le curseur de pagination est invalide.", req.partnerRequestId);
        }
        try {
            let query = supabase
                .from("xera_partner_submissions")
                .select("id,project_id,owner_user_id,status,creator_note,external_reference,submitted_at,reviewed_at,published_at")
                .eq("integration_slug", integration)
                .neq("status", "withdrawn")
                .order("submitted_at", { ascending: false })
                .order("id", { ascending: false })
                .limit(limit + 1);
            if (status) query = query.eq("status", status);
            if (decodedCursor) {
                query = query.or(`submitted_at.lt.${decodedCursor.submitted_at},and(submitted_at.eq.${decodedCursor.submitted_at},id.lt.${decodedCursor.id})`);
            }
            const { data: rows, error } = await query;
            if (error) throw error;

            const page = rows || [];
            const hasMore = page.length > limit;
            const selected = page.slice(0, limit);
            const ids = selected.map((row) => row.project_id);
            const [{ data: projects, error: projectsError }, { data: people, error: peopleError }] = ids.length
                ? await Promise.all([
                    supabase.from("arcs").select("id,user_id,title,goal,description,status,stage_level,milestones,media_url,created_at,updated_at").in("id", ids).is("page_id", null),
                    supabase.from("users").select("id,name,avatar").in("id", [...new Set(selected.map((row) => row.owner_user_id).filter(Boolean))]),
                ])
                : [{ data: [], error: null }, { data: [], error: null }];
            if (projectsError || peopleError) throw projectsError || peopleError;
            const projectById = new Map((projects || []).map((item) => [item.id, item]));
            const personById = new Map((people || []).map((item) => [item.id, item]));
            const data = selected.flatMap((submission) => {
                const project = projectById.get(submission.project_id);
                if (!project) return [];
                return [{
                    submission: includeEditorialDetails ? {
                        id: submission.id,
                        status: submission.status,
                        note: submission.creator_note,
                        external_reference: submission.external_reference,
                        submitted_at: submission.submitted_at,
                        reviewed_at: submission.reviewed_at,
                        published_at: submission.published_at,
                    } : { id: submission.id },
                    project: {
                        id: project.id,
                        title: project.title,
                        goal: project.goal,
                        description: project.description,
                        progress_status: project.status,
                        stage: project.stage_level,
                        milestones: Array.isArray(project.milestones) ? project.milestones : [],
                        cover_url: project.media_url,
                        updated_at: project.updated_at || project.created_at,
                        creator: personById.get(submission.owner_user_id) || null,
                    },
                }];
            });
            return res.json({
                data,
                pagination: { limit, has_more: hasMore, next_cursor: hasMore ? encodeSubmissionCursor(selected[selected.length - 1]) : null },
                request_id: req.partnerRequestId,
            });
        } catch (error) {
            console.error("Partner API projects error:", error?.code || error?.message || "unknown error");
            return sendError(res, 503, "DATA_UNAVAILABLE", "Les projets partenaires sont temporairement indisponibles.", req.partnerRequestId);
        }
    }

    router.get("/projects", authenticateApiKey, requireScope("projects:read"), listProjects);
    router.get("/submissions", authenticateApiKey, requireScope("submissions:read"), listProjects);

    router.get("/submissions/:id", authenticateApiKey, requireScope("submissions:read"), async (req, res) => {
        const { id } = req.params;
        if (!UUID.test(id)) return sendError(res, 400, "INVALID_SUBMISSION_ID", "L'identifiant de soumission est invalide.", req.partnerRequestId);
        try {
            const { data: submission, error: submissionError } = await supabase
                .from("xera_partner_submissions")
                .select("id,project_id,owner_user_id,status,creator_note,review_note,external_reference,submitted_at,reviewed_at,published_at,updated_at")
                .eq("id", id)
                .eq("integration_slug", req.partnerApiKey.integration_slug)
                .maybeSingle();
            if (submissionError) throw submissionError;
            if (!submission) return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission est introuvable.", req.partnerRequestId);

            const [{ data: project, error: projectError }, { data: creator, error: creatorError }] = await Promise.all([
                supabase.from("arcs")
                    .select("id,user_id,page_id,title,goal,description,status,stage_level,milestones,media_url,created_at,updated_at")
                    .eq("id", submission.project_id)
                    .is("page_id", null)
                    .maybeSingle(),
                supabase.from("users")
                    .select("id,name,avatar")
                    .eq("id", submission.owner_user_id)
                    .maybeSingle(),
            ]);
            if (projectError || creatorError) throw projectError || creatorError;
            if (!project) return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission est introuvable.", req.partnerRequestId);

            return res.json({
                data: {
                    submission: {
                        id: submission.id,
                        status: submission.status,
                        note: submission.creator_note,
                        review_note: submission.review_note,
                        external_reference: submission.external_reference,
                        submitted_at: submission.submitted_at,
                        reviewed_at: submission.reviewed_at,
                        published_at: submission.published_at,
                        updated_at: submission.updated_at,
                    },
                    project: {
                        id: project.id,
                        title: project.title,
                        goal: project.goal,
                        description: project.description,
                        progress_status: project.status,
                        stage: project.stage_level,
                        milestones: Array.isArray(project.milestones) ? project.milestones : [],
                        cover_url: project.media_url,
                        updated_at: project.updated_at || project.created_at,
                        creator: creator || null,
                    },
                },
                request_id: req.partnerRequestId,
            });
        } catch (error) {
            console.error("Partner API submission detail error:", error?.code || error?.message || "unknown error");
            return sendError(res, 503, "SUBMISSION_UNAVAILABLE", "Cette soumission est temporairement indisponible.", req.partnerRequestId);
        }
    });

    router.get("/submissions/:id/events", authenticateApiKey, requireScope("submissions:read"), async (req, res) => {
        const { id } = req.params;
        const cursor = String(req.query.cursor || "").trim();
        const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 50));
        if (!UUID.test(id)) return sendError(res, 400, "INVALID_SUBMISSION_ID", "L'identifiant de soumission est invalide.", req.partnerRequestId);
        if (cursor && (!/^\d{1,19}$/.test(cursor) || BigInt(cursor) > 9223372036854775807n)) {
            return sendError(res, 400, "INVALID_CURSOR", "Le curseur de journal est invalide.", req.partnerRequestId);
        }
        try {
            const integration = req.partnerApiKey.integration_slug;
            const { data: submission, error: submissionError } = await supabase
                .from("xera_partner_submissions")
                .select("id")
                .eq("id", id)
                .eq("integration_slug", integration)
                .maybeSingle();
            if (submissionError) throw submissionError;
            if (!submission) return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission est introuvable.", req.partnerRequestId);

            let query = supabase.from("xera_partner_submission_audit_logs")
                .select("id,actor_type,previous_status,next_status,note,created_at")
                .eq("submission_id", id)
                .eq("integration_slug", integration)
                .order("id", { ascending: true })
                .limit(limit + 1);
            if (cursor) query = query.gt("id", cursor);
            const { data: rows, error } = await query;
            if (error) throw error;
            const page = rows || [];
            const hasMore = page.length > limit;
            const events = page.slice(0, limit);
            return res.json({
                data: events,
                pagination: { limit, has_more: hasMore, next_cursor: hasMore ? String(events[events.length - 1]?.id || "") : null },
                request_id: req.partnerRequestId,
            });
        } catch (error) {
            console.error("Partner API submission events error:", error?.code || error?.message || "unknown error");
            return sendError(res, 503, "EVENTS_UNAVAILABLE", "Le journal de cette soumission est temporairement indisponible.", req.partnerRequestId);
        }
    });

    router.patch("/submissions/:id", authenticateApiKey, requireScope("submissions:review"), async (req, res) => {
        const { id } = req.params;
        const nextStatus = String(req.body?.status || "").trim();
        const allowed = ["under_review", "approved", "changes_requested", "rejected", "published"];
        const reviewNote = String(req.body?.review_note || "").trim();
        const externalReference = String(req.body?.external_reference || "").trim();
        if (!UUID.test(id) || !allowed.includes(nextStatus) || reviewNote.length > 2000 || externalReference.length > 255) {
            return sendError(res, 400, "INVALID_REVIEW", "Le statut, l'identifiant ou les champs de revue sont invalides.", req.partnerRequestId);
        }
        try {
            const { data: updated, error } = await supabase.rpc("review_xera_partner_submission", {
                p_submission_id: id,
                p_api_key_id: req.partnerApiKey.id,
                p_integration_slug: req.partnerApiKey.integration_slug,
                p_next_status: nextStatus,
                p_review_note: reviewNote || null,
                p_external_reference: externalReference || null,
            });
            if (error?.code === "23514") return sendError(res, 409, "INVALID_STATUS_TRANSITION", "Cette transition éditoriale n'est pas autorisée.", req.partnerRequestId);
            if (error) throw error;
            if (!updated?.length) return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission est introuvable.", req.partnerRequestId);
            const saved = updated[0];
            return res.json({
                data: {
                    id: saved.id,
                    project_id: saved.project_id,
                    status: saved.status,
                    creator_note: saved.creator_note,
                    review_note: saved.review_note,
                    external_reference: saved.external_reference,
                    submitted_at: saved.submitted_at,
                    reviewed_at: saved.reviewed_at,
                    published_at: saved.published_at,
                    updated_at: saved.updated_at,
                },
                request_id: req.partnerRequestId,
            });
        } catch (error) {
            console.error("Partner API review error:", error?.code || error?.message || "unknown error");
            return sendError(res, 503, "SUBMISSION_UNAVAILABLE", "La décision n'a pas pu être enregistrée.", req.partnerRequestId);
        }
    });

    return router;
}

function createPartnerSubmissionRouter({ supabase }) {
    const router = express.Router();

    router.use((_req, res, next) => {
        res.setHeader("Cache-Control", "no-store, private");
        return next();
    });

    async function getUser(req, res) {
        const authorization = String(req.headers.authorization || "");
        const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
        if (!token) {
            res.status(401).json({ error: "Connectez-vous pour transmettre ce projet." });
            return null;
        }
        try {
            const { data, error } = await supabase.auth.getUser(token);
            if (error || !data?.user?.id) {
                res.status(401).json({ error: "Votre session a expiré. Reconnectez-vous." });
                return null;
            }
            return data.user;
        } catch (_) {
            res.status(503).json({ error: "Le service d’authentification est temporairement indisponible." });
            return null;
        }
    }

    router.get("/:projectId", async (req, res) => {
        const user = await getUser(req, res);
        if (!user) return;
        if (!UUID.test(req.params.projectId)) return res.status(400).json({ error: "Projet invalide." });
        try {
            const { data: arc, error: arcError } = await supabase.from("arcs")
                .select("id,user_id,page_id")
                .eq("id", req.params.projectId)
                .maybeSingle();
            if (arcError) throw arcError;
            if (!arc || arc.user_id !== user.id || arc.page_id) return res.status(404).json({ error: "Projet introuvable." });
            const [{ data: partner, error: partnerError }, { data, error }] = await Promise.all([
                supabase.from("xera_api_partners").select("status").eq("integration_slug", "findinrdc").maybeSingle(),
                supabase.from("xera_partner_submissions")
                    .select("id,status,creator_note,review_note,external_reference,submitted_at,reviewed_at,published_at")
                    .eq("integration_slug", "findinrdc")
                    .eq("project_id", arc.id)
                    .maybeSingle(),
            ]);
            if (partnerError || error) throw partnerError || error;
            return res.json({ available: partner?.status === "active", submission: data || null });
        } catch (error) {
            console.error("FindIn submission status error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "Le statut de transmission est indisponible." });
        }
    });

    router.post("/", async (req, res) => {
        const user = await getUser(req, res);
        if (!user) return;
        const projectId = String(req.body?.project_id || "").trim();
        const note = String(req.body?.note || "").trim();
        if (!UUID.test(projectId) || note.length > 2000) return res.status(400).json({ error: "Projet ou note invalide." });
        try {
            const { data: partner, error: partnerError } = await supabase.from("xera_api_partners")
                .select("status")
                .eq("integration_slug", "findinrdc")
                .maybeSingle();
            if (partnerError) throw partnerError;
            if (partner?.status !== "active") return res.status(409).json({ error: "La transmission FindInRDC sera disponible après validation et activation du partenariat." });

            const { data: arc, error: arcError } = await supabase.from("arcs")
                .select("id,user_id,page_id,title,status")
                .eq("id", projectId)
                .maybeSingle();
            if (arcError) throw arcError;
            if (!arc || arc.user_id !== user.id || arc.page_id || arc.status === "deleted") {
                return res.status(404).json({ error: "Seul le propriétaire d'un projet personnel actif peut le transmettre." });
            }
            const { data: existing, error: existingError } = await supabase.from("xera_partner_submissions")
                .select("id,status")
                .eq("integration_slug", "findinrdc")
                .eq("project_id", projectId)
                .maybeSingle();
            if (existingError) throw existingError;
            if (existing && !["rejected", "changes_requested", "withdrawn"].includes(existing.status)) {
                return res.status(409).json({ error: "Ce projet a déjà une transmission active vers FindInRDC." });
            }
            const { data, error } = await supabase.rpc("submit_xera_partner_project", {
                p_project_id: projectId,
                p_user_id: user.id,
                p_note: note || null,
            });
            if (error?.code === "55000") return res.status(409).json({ error: "La transmission FindInRDC n’est pas activée." });
            if (error?.code === "42501") return res.status(404).json({ error: "Seul le propriétaire d'un projet personnel actif peut le transmettre." });
            if (error?.code === "23505") return res.status(409).json({ error: "Ce projet a déjà une transmission active vers FindInRDC." });
            if (error) throw error;
            const submission = data?.[0];
            if (!submission) return res.status(404).json({ error: "Projet introuvable." });
            return res.status(existing ? 200 : 201).json({ submission: {
                id: submission.id,
                status: submission.status,
                creator_note: submission.creator_note,
                submitted_at: submission.submitted_at,
            } });
        } catch (error) {
            console.error("FindIn submission create error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "Le projet n'a pas pu être transmis. Réessayez plus tard." });
        }
    });

    router.post("/:projectId/withdraw", async (req, res) => {
        const user = await getUser(req, res);
        if (!user) return;
        if (!UUID.test(req.params.projectId)) return res.status(400).json({ error: "Projet invalide." });
        try {
            const { data, error } = await supabase.rpc("withdraw_xera_partner_submission", {
                p_project_id: req.params.projectId,
                p_user_id: user.id,
            });
            if (error?.code === "23514") return res.status(409).json({ error: "Cette transmission ne peut plus être retirée après sa publication." });
            if (error) throw error;
            const submission = data?.[0];
            if (!submission) return res.status(404).json({ error: "Transmission FindInRDC introuvable." });
            return res.json({ submission: { id: submission.id, status: submission.status, updated_at: submission.updated_at } });
        } catch (error) {
            console.error("FindIn submission withdrawal error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "La transmission n'a pas pu être retirée." });
        }
    });

    return router;
}

function createPartnerApiAdminRouter({ supabase, authenticateSuperAdmin }) {
    const router = express.Router();

    // API keys and, especially, newly generated secrets must never be cached.
    router.use((_req, res, next) => {
        res.setHeader("Cache-Control", "no-store, private");
        res.setHeader("Pragma", "no-cache");
        return next();
    });

    router.use(async (req, res, next) => {
        try {
            const auth = await authenticateSuperAdmin(req);
            if (auth.error) return res.status(auth.error.status).json({ error: auth.error.message });
            req.partnerAdmin = auth.user;
            return next();
        } catch (_) {
            return res.status(503).json({ error: "Le service d’authentification est temporairement indisponible." });
        }
    });

    router.get("/partners", async (_req, res) => {
        try {
            const { data, error } = await supabase.from("xera_api_partners")
                .select("id,name,integration_slug,contact_email,description,status,allowed_scopes,default_rate_limit_per_minute,max_rate_limit_per_minute,created_by,updated_by,created_at,updated_at")
                .order("created_at", { ascending: false });
            if (error) throw error;
            return res.json({ items: data || [] });
        } catch (error) {
            console.error("Partner API partner list error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "La liste des partenaires API est indisponible." });
        }
    });

    router.post("/partners", async (req, res) => {
        const name = String(req.body?.name || "").trim();
        const integrationSlug = String(req.body?.integration_slug || "").trim().toLowerCase();
        const contactEmail = String(req.body?.contact_email || "").trim();
        const description = String(req.body?.description || "").trim();
        const status = String(req.body?.status || "pending");
        const scopes = normalizeScopes(req.body?.allowed_scopes);
        const maxRate = Number(req.body?.max_rate_limit_per_minute ?? 600);
        const defaultRate = Number(req.body?.default_rate_limit_per_minute ?? 120);
        const emailValid = !contactEmail || (contactEmail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail));
        if (name.length < 2 || name.length > 120 || !INTEGRATION_SLUG.test(integrationSlug)
            || contactEmail.length > 254 || !emailValid || description.length > 2000
            || !["pending", "active"].includes(status) || !scopes
            || !Number.isInteger(maxRate) || maxRate < 1 || maxRate > 600
            || !Number.isInteger(defaultRate) || defaultRate < 1 || defaultRate > maxRate) {
            return res.status(400).json({ error: "Vérifiez le nom, l’identifiant, le contact, le statut, les permissions et les limites." });
        }
        try {
            const { data, error } = await supabase.rpc("create_xera_api_partner", {
                p_name: name,
                p_integration_slug: integrationSlug,
                p_contact_email: contactEmail || null,
                p_description: description || null,
                p_status: status,
                p_allowed_scopes: scopes,
                p_default_rate_limit_per_minute: defaultRate,
                p_max_rate_limit_per_minute: maxRate,
                p_actor_id: req.partnerAdmin.id,
            });
            if (error) throw error;
            const partner = data?.[0];
            if (!partner) throw new Error("Partner creation returned no row");
            return res.status(201).json({ partner });
        } catch (error) {
            console.error("Partner API partner create error:", error?.code || error?.message || "unknown error");
            if (error?.code === "23505") return res.status(409).json({ error: "Cet identifiant d’intégration est déjà utilisé." });
            return res.status(503).json({ error: "Le partenaire API n’a pas pu être créé." });
        }
    });

    router.patch("/partners/:id", async (req, res) => {
        if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Identifiant de partenaire invalide." });
        const body = req.body || {};
        const patch = {};
        if (Object.hasOwn(body, "name")) {
            patch.name = String(body.name || "").trim();
            if (patch.name.length < 2 || patch.name.length > 120) return res.status(400).json({ error: "Nom invalide." });
        }
        if (Object.hasOwn(body, "contact_email")) {
            patch.contact_email = String(body.contact_email || "").trim();
            if (patch.contact_email.length > 254 || (patch.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.contact_email))) return res.status(400).json({ error: "Adresse de contact invalide." });
        }
        if (Object.hasOwn(body, "description")) {
            patch.description = String(body.description || "").trim();
            if (patch.description.length > 2000) return res.status(400).json({ error: "Description trop longue." });
        }
        if (Object.hasOwn(body, "status")) {
            patch.status = String(body.status || "");
            if (!["pending", "active", "suspended", "terminated"].includes(patch.status)) return res.status(400).json({ error: "Statut partenaire invalide." });
        }
        if (Object.hasOwn(body, "allowed_scopes")) {
            patch.allowed_scopes = normalizeScopes(body.allowed_scopes);
            if (!patch.allowed_scopes) return res.status(400).json({ error: "Permissions partenaire invalides." });
        }
        for (const field of ["default_rate_limit_per_minute", "max_rate_limit_per_minute"]) {
            if (!Object.hasOwn(body, field)) continue;
            patch[field] = Number(body[field]);
            if (!Number.isInteger(patch[field]) || patch[field] < 1 || patch[field] > 600) return res.status(400).json({ error: "Limite de requêtes invalide." });
        }
        if (Object.hasOwn(patch, "default_rate_limit_per_minute") && Object.hasOwn(patch, "max_rate_limit_per_minute")
            && patch.default_rate_limit_per_minute > patch.max_rate_limit_per_minute) {
            return res.status(400).json({ error: "La limite par défaut dépasse la limite maximale." });
        }
        if (!Object.keys(patch).length) return res.status(400).json({ error: "Aucune modification fournie." });
        try {
            const { data, error } = await supabase.rpc("update_xera_api_partner", {
                p_partner_id: req.params.id,
                p_actor_id: req.partnerAdmin.id,
                p_set_name: Object.hasOwn(patch, "name"), p_name: patch.name || null,
                p_set_contact_email: Object.hasOwn(patch, "contact_email"), p_contact_email: patch.contact_email || null,
                p_set_description: Object.hasOwn(patch, "description"), p_description: patch.description || null,
                p_set_status: Object.hasOwn(patch, "status"), p_status: patch.status || null,
                p_set_allowed_scopes: Object.hasOwn(patch, "allowed_scopes"), p_allowed_scopes: patch.allowed_scopes || null,
                p_set_default_rate_limit: Object.hasOwn(patch, "default_rate_limit_per_minute"), p_default_rate_limit_per_minute: patch.default_rate_limit_per_minute || null,
                p_set_max_rate_limit: Object.hasOwn(patch, "max_rate_limit_per_minute"), p_max_rate_limit_per_minute: patch.max_rate_limit_per_minute || null,
            });
            if (error) throw error;
            const partner = data?.[0];
            if (!partner) return res.status(404).json({ error: "Partenaire introuvable ou clôturé." });
            return res.json({ partner });
        } catch (error) {
            console.error("Partner API partner update error:", error?.code || error?.message || "unknown error");
            if (error?.code === "23514") return res.status(409).json({ error: "Réduisez d’abord les permissions des clés actives concernées." });
            return res.status(503).json({ error: "Le partenaire API n’a pas pu être modifié." });
        }
    });

    router.get("/audit", async (req, res) => {
        const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 50));
        try {
            const { data, error } = await supabase.from("xera_partner_api_audit_logs")
                .select("id,actor_id,api_key_id,action,metadata,created_at")
                .order("created_at", { ascending: false })
                .limit(limit);
            if (error) throw error;
            return res.json({ items: data || [] });
        } catch (error) {
            console.error("Partner API audit list error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "Le journal des accès partenaires est indisponible." });
        }
    });

    router.get("/keys", async (_req, res) => {
        try {
            const { data, error } = await supabase.from("xera_partner_api_keys")
                .select(KEY_SELECT)
                .order("created_at", { ascending: false });
            if (error) throw error;
            return res.json({ items: (data || []).map(publicKeyRow) });
        } catch (error) {
            console.error("Partner API key list error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "La liste des clés API est indisponible." });
        }
    });

    router.post("/keys", async (req, res) => {
        const label = String(req.body?.label || "").trim();
        const partnerId = String(req.body?.partner_id || "");
        const environment = String(req.body?.environment || "live");
        const scopes = normalizeScopes(req.body?.scopes);
        const rateLimit = Number(req.body?.rate_limit_per_minute || 120);
        const expiry = normalizeExpiry(req.body?.expires_at);
        if (label.length < 2 || label.length > 100 || !UUID.test(partnerId) || environment !== "live" || !scopes || !Number.isInteger(rateLimit) || rateLimit < 1 || rateLimit > 600 || !expiry) {
            return res.status(400).json({ error: "Vérifiez le nom, l'intégration, l'environnement, les permissions, la limite et l'expiration." });
        }
        let partner;
        try {
            const { data, error } = await supabase.from("xera_api_partners")
                .select("id,integration_slug,status,allowed_scopes,default_rate_limit_per_minute,max_rate_limit_per_minute")
                .eq("id", partnerId)
                .maybeSingle();
            if (error) throw error;
            partner = data;
        } catch (error) {
            console.error("Partner API key partner lookup failed:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "Le partenaire n’a pas pu être vérifié." });
        }
        if (!partner || partner.status !== "active") return res.status(409).json({ error: "Activez d’abord la fiche partenaire." });
        if (scopes.some((scope) => !partner.allowed_scopes.includes(scope))) return res.status(400).json({ error: "Une clé ne peut pas dépasser les permissions autorisées sur la fiche partenaire." });
        if (rateLimit > partner.max_rate_limit_per_minute) return res.status(400).json({ error: "La limite de cette clé dépasse le maximum autorisé par la fiche partenaire." });
        const { token, prefix } = createSecret(environment);
        try {
            const { data, error } = await supabase.rpc("create_xera_partner_api_key", {
                p_label: label,
                p_integration_slug: partner.integration_slug,
                p_environment: environment,
                p_key_prefix: prefix,
                p_key_hash: hashSecret(token),
                p_scopes: scopes,
                p_rate_limit_per_minute: rateLimit,
                p_expires_at: expiry.value,
                p_actor_id: req.partnerAdmin.id,
            });
            if (error) throw error;
            const key = data?.[0];
            if (!key) throw new Error("Partner API key creation returned no row");
            return res.status(201).json({ key: publicKeyRow(key), secret: token, shown_once: true });
        } catch (error) {
            console.error("Partner API key create error:", error?.code || error?.message || "unknown error");
            return res.status(["23505", "23514"].includes(error?.code) ? 409 : 503).json({ error: ["23505", "23514"].includes(error?.code) ? "La politique partenaire a changé ou la clé existe déjà. Actualisez puis réessayez." : "La clé API n'a pas pu être créée." });
        }
    });

    router.patch("/keys/:id", async (req, res) => {
        if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Identifiant de clé invalide." });
        const patch = {};
        if (Object.hasOwn(req.body || {}, "label")) {
            const label = String(req.body.label).trim();
            if (label.length < 2 || label.length > 100) return res.status(400).json({ error: "Nom invalide." });
            patch.label = label;
        }
        if (Object.hasOwn(req.body || {}, "scopes")) {
            const scopes = normalizeScopes(req.body.scopes);
            if (!scopes) return res.status(400).json({ error: "Permissions invalides." });
            patch.scopes = scopes;
        }
        if (Object.hasOwn(req.body || {}, "rate_limit_per_minute")) {
            const limit = Number(req.body.rate_limit_per_minute);
            if (!Number.isInteger(limit) || limit < 1 || limit > 600) return res.status(400).json({ error: "Limite de requêtes invalide." });
            patch.rate_limit_per_minute = limit;
        }
        if (Object.hasOwn(req.body || {}, "expires_at")) {
            const expiry = normalizeExpiry(req.body.expires_at);
            if (!expiry) return res.status(400).json({ error: "Date d'expiration invalide." });
            patch.expires_at = expiry.value;
        }
        if (!Object.keys(patch).length) return res.status(400).json({ error: "Aucune modification fournie." });
        try {
            const { data, error } = await supabase.rpc("update_xera_partner_api_key", {
                p_api_key_id: req.params.id,
                p_actor_id: req.partnerAdmin.id,
                p_set_label: Object.hasOwn(patch, "label"),
                p_label: patch.label || null,
                p_set_scopes: Object.hasOwn(patch, "scopes"),
                p_scopes: patch.scopes || null,
                p_set_rate_limit: Object.hasOwn(patch, "rate_limit_per_minute"),
                p_rate_limit_per_minute: patch.rate_limit_per_minute || null,
                p_set_expires_at: Object.hasOwn(patch, "expires_at"),
                p_expires_at: patch.expires_at ?? null,
            });
            if (error) throw error;
            const key = data?.[0];
            if (!key) return res.status(404).json({ error: "Clé active introuvable." });
            return res.json({ key: publicKeyRow(key) });
        } catch (error) {
            console.error("Partner API key update error:", error?.code || error?.message || "unknown error");
            if (error?.code === "23514") return res.status(409).json({ error: "La modification dépasse les permissions ou la limite du partenaire." });
            return res.status(503).json({ error: "La clé API n'a pas pu être modifiée." });
        }
    });

    router.post("/keys/:id/rotate", async (req, res) => {
        if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Identifiant de clé invalide." });
        try {
            const { data: current, error: readError } = await supabase.from("xera_partner_api_keys")
                .select("id,key_prefix,environment")
                .eq("id", req.params.id)
                .is("revoked_at", null)
                .maybeSingle();
            if (readError) throw readError;
            if (!current) return res.status(404).json({ error: "Clé active introuvable." });
            const { token, prefix } = createSecret(current.environment);
            const { data, error } = await supabase.rpc("rotate_xera_partner_api_key", {
                p_api_key_id: current.id,
                p_expected_prefix: current.key_prefix,
                p_key_prefix: prefix,
                p_key_hash: hashSecret(token),
                p_actor_id: req.partnerAdmin.id,
            });
            if (error) throw error;
            const key = data?.[0];
            if (!key) return res.status(409).json({ error: "La clé a changé pendant sa rotation." });
            return res.json({ key: publicKeyRow(key), secret: token, shown_once: true });
        } catch (error) {
            console.error("Partner API key rotation error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "La clé n'a pas pu être renouvelée." });
        }
    });

    router.post("/keys/:id/revoke", async (req, res) => {
        if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Identifiant de clé invalide." });
        try {
            const { data, error } = await supabase.rpc("revoke_xera_partner_api_key", {
                p_api_key_id: req.params.id,
                p_actor_id: req.partnerAdmin.id,
            });
            if (error) throw error;
            const key = data?.[0];
            if (!key) return res.status(404).json({ error: "Clé active introuvable." });
            return res.json({ key: publicKeyRow(key) });
        } catch (error) {
            console.error("Partner API key revoke error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "La clé n'a pas pu être révoquée." });
        }
    });

    return router;
}

module.exports = {
    API_SCOPES,
    createPartnerApiAdminRouter,
    createPartnerApiRouter,
    createPartnerSubmissionRouter,
};
