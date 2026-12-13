const crypto = require("crypto");
const express = require("express");
const { API_SCOPE_CATALOG, API_SCOPE_NAMES, SHARE_FIELD_CATALOG, SHARE_FIELD_NAMES } = require("./partner-catalog");

const API_SCOPES = API_SCOPE_NAMES;
const INTEGRATION_SLUG = /^[a-z0-9][a-z0-9-]{1,48}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY_SELECT = "id,partner_id,label,integration_slug,environment,key_prefix,scopes,rate_limit_per_minute,expires_at,last_used_at,revoked_at,created_at,updated_at";
const API_ERROR_DOC = "https://xera1.xyz/docs/api/partenaires#erreurs";
const XERA1_BRAND = Object.freeze({
    id: "xera1",
    name: "XERA1",
    attribution_label: "Projet partagé depuis XERA1",
    home_url: "https://xera1.xyz",
    logo_url: "https://xera1.xyz/icons/logo.png",
    attribution_required: true,
});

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

function normalizeDataFields(value) {
    if (!Array.isArray(value)) return null;
    const fields = [...new Set(value.map((item) => String(item || "").trim()))];
    if (!fields.includes("project_core") || fields.some((field) => !SHARE_FIELD_NAMES.includes(field))) return null;
    return fields;
}

function validateHttpsUrl(value, { required = false } = {}) {
    const raw = String(value || "").trim();
    if (!raw) return required ? null : { value: null };
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) return null;
        return { value: parsed.toString() };
    } catch (_) {
        return null;
    }
}

function canReadSharedField(scopes, field) {
    const definition = SHARE_FIELD_CATALOG.find((item) => item.field === field);
    return Boolean(definition && scopes.includes(definition.scope));
}

function dataFieldsWithinScopes(fields, scopes) {
    return fields.every((field) => canReadSharedField(scopes, field));
}

function normalizeConsentVersion(value) {
    const version = String(value || "").trim();
    return /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(version) ? version : null;
}

function projectProvenance(projectId) {
    return {
        ...XERA1_BRAND,
        project_url: `${XERA1_BRAND.home_url}/arc/${encodeURIComponent(projectId)}`,
    };
}

function serializeSharedProject({ submission, project, creator, scopes }) {
    const sharedFields = new Set(submission.shared_fields || ["project_core"]);
    const result = { id: project.id };
    if (sharedFields.has("project_core") && canReadSharedField(scopes, "project_core")) {
        result.title = project.title;
        result.goal = project.goal;
        result.description = project.description;
        result.provenance = projectProvenance(project.id);
    }
    if (sharedFields.has("project_progress") && canReadSharedField(scopes, "project_progress")) {
        result.progress_status = project.status;
        result.stage = project.stage_level;
        result.milestones = Array.isArray(project.milestones) ? project.milestones : [];
        result.updated_at = project.updated_at || project.created_at;
    }
    if (sharedFields.has("project_media") && canReadSharedField(scopes, "project_media")) {
        result.cover_url = project.media_url || null;
    }
    if (sharedFields.has("creator_profile") && canReadSharedField(scopes, "creator_profile")) {
        result.creator = creator ? {
            name: creator.name || null,
            avatar: creator.avatar || null,
            profile_url: `${XERA1_BRAND.home_url}/u/${encodeURIComponent(creator.id)}`,
        } : null;
    }
    return result;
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
    router.get("/brand", (_req, res) => res.json({ brand: XERA1_BRAND }));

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
            if (key.environment === "test") {
                res.setHeader("X-XERA1-Environment", "test");
                res.setHeader("X-XERA1-Sandbox", "true");
            }

            const { data: partner, error: partnerError } = await supabase
                .from("xera_api_partners")
                .select("id,integration_slug,status,allowed_scopes,max_rate_limit_per_minute,consent_version")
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

    async function listSandboxProjects(req, res, { includeEditorialDetails, limit, status, decodedCursor }) {
        try {
            let query = supabase.from("xera_partner_api_sandbox_submissions")
                .select("id,project_id,status,creator_note,review_note,external_reference,shared_fields,consent_version,project_snapshot,creator_snapshot,submitted_at,reviewed_at,published_at,updated_at")
                .eq("partner_id", req.partnerApiKey.partner_id)
                .order("submitted_at", { ascending: false })
                .order("id", { ascending: false })
                .limit(limit + 1);
            if (includeEditorialDetails) query = query.neq("status", "withdrawn");
            else query = query.not("status", "in", "(withdrawal_requested,withdrawn)");
            if (status) query = query.eq("status", status);
            if (decodedCursor) query = query.or(`submitted_at.lt.${decodedCursor.submitted_at},and(submitted_at.eq.${decodedCursor.submitted_at},id.lt.${decodedCursor.id})`);
            const { data: rows, error } = await query;
            if (error) throw error;
            const page = rows || [];
            const hasMore = page.length > limit;
            const selected = page.slice(0, limit);
            const data = selected.map((row) => {
                const isWithdrawal = row.status === "withdrawal_requested";
                const submission = {
                    id: row.id,
                    status: row.status,
                    project_id: row.project_id,
                    note: !isWithdrawal && includeEditorialDetails && row.shared_fields.includes("creator_message")
                        ? row.creator_note : null,
                    external_reference: isWithdrawal ? null : row.external_reference,
                    submitted_at: row.submitted_at,
                    reviewed_at: row.reviewed_at,
                    published_at: row.published_at,
                    consent_version: row.consent_version,
                    sandbox: true,
                };
                const project = isWithdrawal ? null : serializeSharedProject({
                    submission: row,
                    project: { id: row.project_id, ...(row.project_snapshot || {}) },
                    creator: row.creator_snapshot || null,
                    scopes: req.partnerApiKey.scopes || [],
                });
                if (!includeEditorialDetails) return { submission: { id: row.id }, project };
                return { submission, project };
            });
            return res.json({
                data,
                sandbox: true,
                pagination: { limit, has_more: hasMore, next_cursor: hasMore ? encodeSubmissionCursor(selected[selected.length - 1]) : null },
                request_id: req.partnerRequestId,
            });
        } catch (error) {
            console.error("Partner API sandbox list error:", error?.code || error?.message || "unknown error");
            return sendError(res, 503, "SANDBOX_UNAVAILABLE", "Les données de test sont temporairement indisponibles.", req.partnerRequestId);
        }
    }

    async function listProjects(req, res) {
        const integration = req.partnerApiKey.integration_slug;
        const includeEditorialDetails = req.route?.path === "/submissions";
        const scopes = req.partnerApiKey.scopes || [];
        const canReadProject = scopes.includes("projects:read");
        const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 25));
        const status = String(req.query.status || "").trim();
        const cursor = String(req.query.cursor || "").trim();
        if (status && !includeEditorialDetails) {
            return sendError(res, 400, "STATUS_FILTER_UNSUPPORTED", "Le filtre status est disponible uniquement sur /submissions.", req.partnerRequestId);
        }
        if (status && !["submitted", "under_review", "approved", "changes_requested", "rejected", "published", "withdrawal_requested"].includes(status)) {
            return sendError(res, 400, "INVALID_STATUS", "Le filtre status est invalide.", req.partnerRequestId);
        }
        const decodedCursor = decodeSubmissionCursor(cursor);
        if (cursor && !decodedCursor) {
            return sendError(res, 400, "INVALID_CURSOR", "Le curseur de pagination est invalide.", req.partnerRequestId);
        }
        if (req.partnerApiKey.environment === "test") {
            return listSandboxProjects(req, res, { includeEditorialDetails, limit, status, decodedCursor });
        }
        try {
            let query = supabase
                .from("xera_partner_submissions")
                .select("id,project_id,owner_user_id,status,creator_note,external_reference,shared_fields,consent_version,consented_at,submitted_at,reviewed_at,published_at")
                .eq("integration_slug", integration)
                .or(`consent_version.eq.${req.partnerApiKey.partner.consent_version},status.eq.withdrawal_requested`)
                .order("submitted_at", { ascending: false })
                .order("id", { ascending: false })
                .limit(limit + 1);
            if (includeEditorialDetails) query = query.neq("status", "withdrawn");
            else query = query.not("status", "in", "(withdrawal_requested,withdrawn)");
            if (status) query = query.eq("status", status);
            if (decodedCursor) {
                query = query.or(`submitted_at.lt.${decodedCursor.submitted_at},and(submitted_at.eq.${decodedCursor.submitted_at},id.lt.${decodedCursor.id})`);
            }
            const { data: rows, error } = await query;
            if (error) throw error;

            const page = rows || [];
            const hasMore = page.length > limit;
            const selected = page.slice(0, limit);
            const visibleRows = selected.filter((row) => row.status !== "withdrawn");
            const ids = canReadProject ? visibleRows.filter((row) => row.status !== "withdrawal_requested").map((row) => row.project_id) : [];
            const needsCreator = scopes.includes("profiles:read")
                && visibleRows.some((row) => row.status !== "withdrawal_requested" && row.shared_fields?.includes("creator_profile"));
            const fetches = ids.length
                ? [supabase.from("arcs").select("id,user_id,title,goal,description,status,stage_level,milestones,media_url,created_at,updated_at").in("id", ids).is("page_id", null)]
                : [];
            if (needsCreator) {
                fetches.push(supabase.from("users").select("id,name,avatar").in("id", [...new Set(selected.map((row) => row.owner_user_id).filter(Boolean))]));
            }
            const results = fetches.length ? await Promise.all(fetches) : [];
            const projectsResult = ids.length ? results[0] : { data: [], error: null };
            const peopleResult = needsCreator ? results[ids.length ? 1 : 0] : { data: [], error: null };
            const { data: projects, error: projectsError } = projectsResult;
            const { data: people, error: peopleError } = peopleResult;
            if (projectsError || peopleError) throw projectsError || peopleError;
            const projectById = new Map((projects || []).map((item) => [item.id, item]));
            const personById = new Map((people || []).map((item) => [item.id, item]));
            const data = visibleRows.flatMap((submission) => {
                const isWithdrawal = submission.status === "withdrawal_requested";
                const project = projectById.get(submission.project_id);
                if (canReadProject && !isWithdrawal && !project) return [];
                const sharedFields = new Set(submission.shared_fields || ["project_core"]);
                return [{
                    submission: includeEditorialDetails ? {
                        id: submission.id,
                        status: submission.status,
                        project_id: submission.project_id,
                        note: !isWithdrawal && sharedFields.has("creator_message") && scopes.includes("submissions:read")
                            ? submission.creator_note : null,
                        external_reference: submission.external_reference,
                        consent_version: submission.consent_version,
                        consented_at: submission.consented_at,
                        submitted_at: submission.submitted_at,
                        reviewed_at: submission.reviewed_at,
                        published_at: submission.published_at,
                    } : { id: submission.id },
                    project: !isWithdrawal && project ? serializeSharedProject({
                        submission,
                        project,
                        creator: personById.get(submission.owner_user_id) || null,
                        scopes,
                    }) : null,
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
        if (req.partnerApiKey.environment === "test") {
            try {
                const { data: submission, error } = await supabase.from("xera_partner_api_sandbox_submissions")
                    .select("id,project_id,status,creator_note,review_note,external_reference,shared_fields,consent_version,project_snapshot,creator_snapshot,submitted_at,reviewed_at,published_at,updated_at")
                    .eq("id", id).eq("partner_id", req.partnerApiKey.partner_id).neq("status", "withdrawn").maybeSingle();
                if (error) throw error;
                if (!submission) return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission de test est introuvable.", req.partnerRequestId);
                const isWithdrawal = submission.status === "withdrawal_requested";
                const project = isWithdrawal ? null : serializeSharedProject({
                    submission,
                    project: { id: submission.project_id, ...(submission.project_snapshot || {}) },
                    creator: submission.creator_snapshot || null,
                    scopes: req.partnerApiKey.scopes || [],
                });
                return res.json({
                    sandbox: true,
                    data: {
                        submission: {
                            id: submission.id,
                            project_id: submission.project_id,
                            status: submission.status,
                            note: !isWithdrawal && submission.shared_fields.includes("creator_message") ? submission.creator_note : null,
                            review_note: isWithdrawal ? null : submission.review_note,
                            external_reference: isWithdrawal ? null : submission.external_reference,
                            consent_version: submission.consent_version,
                            consented_at: submission.submitted_at,
                            submitted_at: submission.submitted_at,
                            reviewed_at: submission.reviewed_at,
                            published_at: submission.published_at,
                            updated_at: submission.updated_at,
                        },
                        project,
                    },
                    request_id: req.partnerRequestId,
                });
            } catch (error) {
                console.error("Partner API sandbox detail error:", error?.code || error?.message || "unknown error");
                return sendError(res, 503, "SANDBOX_UNAVAILABLE", "Cette donnée de test est temporairement indisponible.", req.partnerRequestId);
            }
        }
        try {
            const { data: submission, error: submissionError } = await supabase
                .from("xera_partner_submissions")
                .select("id,project_id,owner_user_id,status,creator_note,review_note,external_reference,shared_fields,consent_version,consented_at,submitted_at,reviewed_at,published_at,updated_at")
                .eq("id", id)
                .eq("integration_slug", req.partnerApiKey.integration_slug)
                .or(`consent_version.eq.${req.partnerApiKey.partner.consent_version},status.eq.withdrawal_requested`)
                .neq("status", "withdrawn")
                .maybeSingle();
            if (submissionError) throw submissionError;
            if (!submission) return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission est introuvable.", req.partnerRequestId);

            const isWithdrawal = submission.status === "withdrawal_requested";
            const scopes = req.partnerApiKey.scopes || [];
            const sharedFields = new Set(submission.shared_fields || ["project_core"]);
            let project = null;
            let creator = null;
            if (!isWithdrawal && scopes.includes("projects:read")) {
                const { data, error } = await supabase.from("arcs")
                    .select("id,user_id,page_id,title,goal,description,status,stage_level,milestones,media_url,created_at,updated_at")
                    .eq("id", submission.project_id)
                    .is("page_id", null)
                    .maybeSingle();
                if (error) throw error;
                project = data;
                if (!project) return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission est introuvable.", req.partnerRequestId);
                if (sharedFields.has("creator_profile") && scopes.includes("profiles:read")) {
                    const { data: person, error: creatorError } = await supabase.from("users")
                        .select("id,name,avatar")
                        .eq("id", submission.owner_user_id)
                        .maybeSingle();
                    if (creatorError) throw creatorError;
                    creator = person;
                }
            }

            return res.json({
                data: {
                    submission: {
                        id: submission.id,
                        project_id: submission.project_id,
                        status: submission.status,
                        note: !isWithdrawal && sharedFields.has("creator_message") && scopes.includes("submissions:read")
                            ? submission.creator_note : null,
                        review_note: isWithdrawal ? null : submission.review_note,
                        external_reference: isWithdrawal ? null : submission.external_reference,
                        consent_version: submission.consent_version,
                        consented_at: submission.consented_at,
                        submitted_at: submission.submitted_at,
                        reviewed_at: submission.reviewed_at,
                        published_at: submission.published_at,
                        updated_at: submission.updated_at,
                    },
                    project: project ? serializeSharedProject({ submission, project, creator, scopes }) : null,
                },
                request_id: req.partnerRequestId,
            });
        } catch (error) {
            console.error("Partner API submission detail error:", error?.code || error?.message || "unknown error");
            return sendError(res, 503, "SUBMISSION_UNAVAILABLE", "Cette soumission est temporairement indisponible.", req.partnerRequestId);
        }
    });

    router.get("/submissions/:id/events", authenticateApiKey, requireScope("submissions:events:read"), async (req, res) => {
        const { id } = req.params;
        const cursor = String(req.query.cursor || "").trim();
        const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 50));
        if (!UUID.test(id)) return sendError(res, 400, "INVALID_SUBMISSION_ID", "L'identifiant de soumission est invalide.", req.partnerRequestId);
        if (cursor && (!/^\d{1,19}$/.test(cursor) || BigInt(cursor) > 9223372036854775807n)) {
            return sendError(res, 400, "INVALID_CURSOR", "Le curseur de journal est invalide.", req.partnerRequestId);
        }
        if (req.partnerApiKey.environment === "test") {
            try {
                const { data: submission, error: submissionError } = await supabase.from("xera_partner_api_sandbox_submissions")
                    .select("id").eq("id", id).eq("partner_id", req.partnerApiKey.partner_id).maybeSingle();
                if (submissionError) throw submissionError;
                if (!submission) return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission de test est introuvable.", req.partnerRequestId);
                let query = supabase.from("xera_partner_api_sandbox_events")
                    .select("id,previous_status,next_status,note,created_at")
                    .eq("submission_id", id).eq("partner_id", req.partnerApiKey.partner_id)
                    .order("id", { ascending: true }).limit(limit + 1);
                if (cursor) query = query.gt("id", cursor);
                const { data: rows, error } = await query;
                if (error) throw error;
                const page = rows || [];
                const hasMore = page.length > limit;
                const events = page.slice(0, limit).map((event) => ({
                    ...event,
                    actor_type: "partner_api",
                }));
                return res.json({
                    sandbox: true,
                    data: events,
                    pagination: { limit, has_more: hasMore, next_cursor: hasMore ? String(events[events.length - 1]?.id || "") : null },
                    request_id: req.partnerRequestId,
                });
            } catch (error) {
                console.error("Partner API sandbox events error:", error?.code || error?.message || "unknown error");
                return sendError(res, 503, "SANDBOX_UNAVAILABLE", "Le journal de test est temporairement indisponible.", req.partnerRequestId);
            }
        }
        try {
            const integration = req.partnerApiKey.integration_slug;
            const { data: submission, error: submissionError } = await supabase
                .from("xera_partner_submissions")
                .select("id,status,consent_version")
                .eq("id", id)
                .eq("integration_slug", integration)
                .maybeSingle();
            if (submissionError) throw submissionError;
            if (!submission || submission.status === "withdrawn"
                || (submission.status !== "withdrawal_requested" && submission.consent_version !== req.partnerApiKey.partner.consent_version)) {
                return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission est introuvable.", req.partnerRequestId);
            }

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
        const allowed = ["under_review", "approved", "changes_requested", "rejected", "published", "withdrawn"];
        const reviewNote = String(req.body?.review_note || "").trim();
        const externalReference = String(req.body?.external_reference || "").trim();
        if (!UUID.test(id) || !allowed.includes(nextStatus) || reviewNote.length > 2000 || externalReference.length > 255) {
            return sendError(res, 400, "INVALID_REVIEW", "Le statut, l'identifiant ou les champs de revue sont invalides.", req.partnerRequestId);
        }
        if (req.partnerApiKey.environment === "test") {
            try {
                const { data, error } = await supabase.rpc("review_xera_partner_api_sandbox_submission", {
                    p_submission_id: id,
                    p_partner_id: req.partnerApiKey.partner_id,
                    p_next_status: nextStatus,
                    p_review_note: reviewNote || null,
                    p_external_reference: externalReference || null,
                });
                if (error?.code === "23514") return sendError(res, 409, "INVALID_STATUS_TRANSITION", "Cette transition éditoriale de test n'est pas autorisée.", req.partnerRequestId);
                if (error) throw error;
                const saved = data?.[0];
                if (!saved) return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission de test est introuvable.", req.partnerRequestId);
                return res.json({
                    sandbox: true,
                    data: {
                        id: saved.id,
                        project_id: saved.project_id,
                        status: saved.status,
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
                console.error("Partner API sandbox review error:", error?.code || error?.message || "unknown error");
                return sendError(res, 503, "SANDBOX_UNAVAILABLE", "La soumission de test n'a pas pu être modifiée.", req.partnerRequestId);
            }
        }
        try {
            const { data: existing, error: existingError } = await supabase.from("xera_partner_submissions")
                .select("id,status,consent_version")
                .eq("id", id).eq("integration_slug", req.partnerApiKey.integration_slug).maybeSingle();
            if (existingError) throw existingError;
            if (!existing || existing.status === "withdrawn"
                || (existing.status !== "withdrawal_requested" && existing.consent_version !== req.partnerApiKey.partner.consent_version)) {
                return sendError(res, 404, "SUBMISSION_NOT_FOUND", "Cette soumission est introuvable.", req.partnerRequestId);
            }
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

    async function getOwnedProject(projectId, user, res) {
        if (!UUID.test(projectId)) {
            res.status(400).json({ error: "Projet invalide." });
            return null;
        }
        const { data: arc, error } = await supabase.from("arcs")
            .select("id,user_id,page_id,status")
            .eq("id", projectId)
            .maybeSingle();
        if (error) throw error;
        if (!arc || arc.user_id !== user.id || arc.page_id || arc.status === "deleted") {
            res.status(404).json({ error: "Seul le propriétaire d'un projet personnel actif peut le transmettre." });
            return null;
        }
        return arc;
    }

    router.get("/", async (req, res) => {
        const user = await getUser(req, res);
        if (!user) return;
        const projectId = String(req.query.project_id || "").trim();
        const arc = await getOwnedProject(projectId, user, res);
        if (!arc) return;
        try {
            const [{ data: partners, error: partnerError }, { data: submissions, error }] = await Promise.all([
                supabase.from("xera_api_partners")
                    .select("name,integration_slug,description,website_url,logo_url,privacy_policy_url,sharing_purpose,requested_data_fields,consent_version,status,creator_submission_enabled")
                    .neq("status", "terminated")
                    .order("name", { ascending: true }),
                supabase.from("xera_partner_submissions")
                    .select("id,integration_slug,project_id,status,creator_note,review_note,external_reference,shared_fields,consent_version,consented_at,submitted_at,reviewed_at,published_at,updated_at")
                    .eq("project_id", arc.id)
                    .eq("owner_user_id", user.id),
            ]);
            if (partnerError || error) throw partnerError || error;
            const submissionBySlug = new Map((submissions || []).map((item) => [item.integration_slug, item]));
            return res.json({
                partners: (partners || []).filter((partner) => {
                    const hasExistingSubmission = submissionBySlug.has(partner.integration_slug);
                    return (partner.status === "active" && partner.creator_submission_enabled) || hasExistingSubmission;
                }).map((partner) => ({
                    ...partner,
                    available: partner.status === "active" && partner.creator_submission_enabled,
                    attribution: XERA1_BRAND,
                    submission: submissionBySlug.get(partner.integration_slug) || null,
                })),
            });
        } catch (error) {
            console.error("Partner submission status error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "Le statut de transmission est indisponible." });
        }
    });

    // Compatibility route for the first, FindInRDC-only client release.
    router.get("/:projectId", async (req, res) => {
        const user = await getUser(req, res);
        if (!user) return;
        try {
            const arc = await getOwnedProject(req.params.projectId, user, res);
            if (!arc) return;
            const [{ data: partner, error: partnerError }, { data: submission, error }] = await Promise.all([
                supabase.from("xera_api_partners").select("status,creator_submission_enabled")
                    .eq("integration_slug", "findinrdc").maybeSingle(),
                supabase.from("xera_partner_submissions")
                    .select("id,status,creator_note,review_note,external_reference,submitted_at,reviewed_at,published_at")
                    .eq("integration_slug", "findinrdc").eq("project_id", arc.id).maybeSingle(),
            ]);
            if (partnerError || error) throw partnerError || error;
            return res.json({ available: partner?.status === "active" && partner.creator_submission_enabled, submission: submission || null });
        } catch (error) {
            console.error("Legacy FindIn submission status error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "Le statut de transmission est indisponible." });
        }
    });

    router.post("/", async (req, res) => {
        const user = await getUser(req, res);
        if (!user) return;
        const projectId = String(req.body?.project_id || "").trim();
        const integrationSlug = String(req.body?.integration_slug || "").trim().toLowerCase();
        const note = String(req.body?.note || "").trim();
        const sharedFields = normalizeDataFields(req.body?.shared_fields);
        const consentVersion = String(req.body?.consent_version || "").trim();
        if (!UUID.test(projectId) || !INTEGRATION_SLUG.test(integrationSlug) || !sharedFields
            || note.length > 2000 || consentVersion.length < 1 || consentVersion.length > 40
            || (note && !sharedFields.includes("creator_message"))) {
            return res.status(400).json({ error: "Projet, partenaire ou consentement invalide." });
        }
        try {
            const { data: partner, error: partnerError } = await supabase.from("xera_api_partners")
                .select("status,creator_submission_enabled,requested_data_fields,consent_version,allowed_scopes")
                .eq("integration_slug", integrationSlug)
                .maybeSingle();
            if (partnerError) throw partnerError;
            if (partner?.status !== "active" || !partner.creator_submission_enabled) return res.status(409).json({ error: "Ce partenaire n’accepte pas encore de projets." });
            if (partner.consent_version !== consentVersion) return res.status(409).json({ error: "Les informations de partage ont changé. Relisez le consentement avant de continuer." });
            if (sharedFields.some((field) => !partner.requested_data_fields.includes(field))) return res.status(400).json({ error: "Le partage demandé ne correspond plus aux données autorisées par le partenaire." });
            const requiredScopes = sharedFields.map((field) => SHARE_FIELD_CATALOG.find((item) => item.field === field)?.scope).filter(Boolean);
            if (requiredScopes.some((scope) => !partner.allowed_scopes.includes(scope))) return res.status(409).json({ error: "La configuration de partage du partenaire est incomplète." });

            const arc = await getOwnedProject(projectId, user, res);
            if (!arc) return;
            const { data: existing, error: existingError } = await supabase.from("xera_partner_submissions")
                .select("id,status")
                .eq("integration_slug", integrationSlug)
                .eq("project_id", projectId)
                .maybeSingle();
            if (existingError) throw existingError;
            if (existing && !["rejected", "changes_requested", "withdrawn"].includes(existing.status)) {
                return res.status(409).json({ error: "Ce projet possède déjà une transmission active vers ce partenaire." });
            }
            const { data, error } = await supabase.rpc("submit_xera_partner_project_v2", {
                p_project_id: projectId,
                p_user_id: user.id,
                p_integration_slug: integrationSlug,
                p_note: note || null,
                p_shared_fields: sharedFields,
                p_consent_version: consentVersion,
            });
            if (error?.code === "55000") return res.status(409).json({ error: "La transmission vers ce partenaire n’est pas activée." });
            if (error?.code === "42501") return res.status(404).json({ error: "Seul le propriétaire d'un projet personnel actif peut le transmettre." });
            if (error?.code === "23505") return res.status(409).json({ error: "Ce projet possède déjà une transmission active vers ce partenaire." });
            if (error?.code === "22023") return res.status(409).json({ error: "Le consentement a changé ou ne correspond pas à la configuration actuelle du partenaire." });
            if (error) throw error;
            const submission = data?.[0];
            if (!submission) return res.status(404).json({ error: "Projet introuvable." });
            return res.status(existing ? 200 : 201).json({ submission: {
                id: submission.id,
                integration_slug: submission.integration_slug,
                status: submission.status,
                creator_note: submission.creator_note,
                shared_fields: submission.shared_fields,
                consent_version: submission.consent_version,
                consented_at: submission.consented_at,
                submitted_at: submission.submitted_at,
            } });
        } catch (error) {
            console.error("Partner submission create error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "Le projet n'a pas pu être transmis. Réessayez plus tard." });
        }
    });

    async function withdrawSubmission(projectId, integrationSlug, user, res) {
        if (!UUID.test(projectId) || !INTEGRATION_SLUG.test(integrationSlug)) {
            return res.status(400).json({ error: "Projet ou partenaire invalide." });
        }
        try {
            const { data, error } = await supabase.rpc("withdraw_xera_partner_submission_v2", {
                p_project_id: projectId,
                p_user_id: user.id,
                p_integration_slug: integrationSlug,
            });
            if (error) throw error;
            const submission = data?.[0];
            if (!submission) return res.status(404).json({ error: "Transmission introuvable." });
            return res.json({ submission: { id: submission.id, integration_slug: submission.integration_slug, status: submission.status, updated_at: submission.updated_at } });
        } catch (error) {
            console.error("Partner submission withdrawal error:", error?.code || error?.message || "unknown error");
            return res.status(503).json({ error: "La demande de retrait n'a pas pu être enregistrée." });
        }
    }

    router.post("/:integrationSlug/:projectId/withdraw", async (req, res) => {
        const user = await getUser(req, res);
        if (!user) return;
        return withdrawSubmission(req.params.projectId, req.params.integrationSlug, user, res);
    });

    router.post("/:projectId/withdraw", async (req, res) => {
        const user = await getUser(req, res);
        if (!user) return;
        const slug = String(req.body?.integration_slug || "findinrdc").trim().toLowerCase();
        return withdrawSubmission(req.params.projectId, slug, user, res);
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

    router.get("/catalog", (_req, res) => res.json({
        scopes: API_SCOPE_CATALOG,
        data_fields: SHARE_FIELD_CATALOG,
        attribution: XERA1_BRAND,
    }));

    router.get("/partners", async (_req, res) => {
        try {
            const { data, error } = await supabase.from("xera_api_partners")
                .select("id,name,integration_slug,contact_email,description,website_url,logo_url,privacy_policy_url,sharing_purpose,status,allowed_scopes,requested_data_fields,consent_version,creator_submission_enabled,default_rate_limit_per_minute,max_rate_limit_per_minute,created_by,updated_by,created_at,updated_at")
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
        const sharingPurpose = String(req.body?.sharing_purpose || "").trim();
        const status = String(req.body?.status || "pending");
        const scopes = normalizeScopes(req.body?.allowed_scopes);
        const requestedDataFields = normalizeDataFields(req.body?.requested_data_fields || ["project_core"]);
        const consentVersion = normalizeConsentVersion(req.body?.consent_version || "1.0");
        const website = validateHttpsUrl(req.body?.website_url);
        const logo = validateHttpsUrl(req.body?.logo_url);
        const privacyPolicy = validateHttpsUrl(req.body?.privacy_policy_url);
        const creatorSubmissionEnabled = req.body?.creator_submission_enabled === true;
        const maxRate = Number(req.body?.max_rate_limit_per_minute ?? 600);
        const defaultRate = Number(req.body?.default_rate_limit_per_minute ?? 120);
        const emailValid = !contactEmail || (contactEmail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail));
        if (name.length < 2 || name.length > 120 || !INTEGRATION_SLUG.test(integrationSlug)
            || contactEmail.length > 254 || !emailValid || description.length > 2000
            || sharingPurpose.length > 1000 || !["pending", "active"].includes(status) || !scopes
            || !requestedDataFields || !dataFieldsWithinScopes(requestedDataFields, scopes) || !consentVersion
            || !website || !logo || !privacyPolicy
            || (creatorSubmissionEnabled && (status !== "active" || !sharingPurpose || !privacyPolicy.value))
            || !Number.isInteger(maxRate) || maxRate < 1 || maxRate > 600
            || !Number.isInteger(defaultRate) || defaultRate < 1 || defaultRate > maxRate) {
            return res.status(400).json({ error: "Vérifiez l’identité, les URL HTTPS, l’usage, les données demandées, les permissions, le statut et les limites." });
        }
        try {
            const { data, error } = await supabase.rpc("create_xera_api_partner_v2", {
                p_name: name,
                p_integration_slug: integrationSlug,
                p_contact_email: contactEmail || null,
                p_description: description || null,
                p_website_url: website.value,
                p_logo_url: logo.value,
                p_privacy_policy_url: privacyPolicy.value,
                p_sharing_purpose: sharingPurpose || null,
                p_status: status,
                p_allowed_scopes: scopes,
                p_requested_data_fields: requestedDataFields,
                p_consent_version: consentVersion,
                p_creator_submission_enabled: creatorSubmissionEnabled,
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
        for (const field of ["website_url", "logo_url", "privacy_policy_url"]) {
            if (!Object.hasOwn(body, field)) continue;
            const url = validateHttpsUrl(body[field]);
            if (!url) return res.status(400).json({ error: "Les liens partenaires doivent être des URL HTTPS valides." });
            patch[field] = url.value;
        }
        if (Object.hasOwn(body, "sharing_purpose")) {
            patch.sharing_purpose = String(body.sharing_purpose || "").trim();
            if (patch.sharing_purpose.length > 1000) return res.status(400).json({ error: "Le but du partage est trop long." });
        }
        if (Object.hasOwn(body, "status")) {
            patch.status = String(body.status || "");
            if (!["pending", "active", "suspended", "terminated"].includes(patch.status)) return res.status(400).json({ error: "Statut partenaire invalide." });
        }
        if (Object.hasOwn(body, "allowed_scopes")) {
            patch.allowed_scopes = normalizeScopes(body.allowed_scopes);
            if (!patch.allowed_scopes) return res.status(400).json({ error: "Permissions partenaire invalides." });
        }
        if (Object.hasOwn(body, "requested_data_fields")) {
            patch.requested_data_fields = normalizeDataFields(body.requested_data_fields);
            if (!patch.requested_data_fields) return res.status(400).json({ error: "Catégories de données invalides : le projet doit inclure les informations principales." });
        }
        if (Object.hasOwn(body, "consent_version")) {
            patch.consent_version = normalizeConsentVersion(body.consent_version);
            if (!patch.consent_version) return res.status(400).json({ error: "Version de consentement invalide." });
        }
        if (Object.hasOwn(body, "creator_submission_enabled")) {
            if (typeof body.creator_submission_enabled !== "boolean") return res.status(400).json({ error: "Le réglage de partage doit être vrai ou faux." });
            patch.creator_submission_enabled = body.creator_submission_enabled;
        }
        const resultingScopes = patch.allowed_scopes || null;
        const resultingFields = patch.requested_data_fields || null;
        if (resultingScopes && resultingFields && !dataFieldsWithinScopes(resultingFields, resultingScopes)) {
            return res.status(400).json({ error: "Chaque catégorie demandée doit être couverte par une permission partenaire." });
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
            const { data, error } = await supabase.rpc("update_xera_api_partner_v2", {
                p_partner_id: req.params.id,
                p_actor_id: req.partnerAdmin.id,
                p_patch: patch,
            });
            if (error) throw error;
            const partner = data?.[0];
            if (!partner) return res.status(404).json({ error: "Partenaire introuvable ou clôturé." });
            return res.json({ partner });
        } catch (error) {
            console.error("Partner API partner update error:", error?.code || error?.message || "unknown error");
            if (error?.code === "22023") return res.status(409).json({ error: "Toute modification de l’identité, de la politique ou des catégories demandées exige une nouvelle version du consentement." });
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
        if (label.length < 2 || label.length > 100 || !UUID.test(partnerId) || !["live", "test"].includes(environment) || !scopes || !Number.isInteger(rateLimit) || rateLimit < 1 || rateLimit > 600 || !expiry) {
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
    API_SCOPE_CATALOG,
    SHARE_FIELD_CATALOG,
    createPartnerApiAdminRouter,
    createPartnerApiRouter,
    createPartnerSubmissionRouter,
};
