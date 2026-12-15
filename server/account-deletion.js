/**
 * Suppression définitive d'un compte : profil, identifiants de connexion et
 * fichiers envoyés (photos, vidéos, pièces jointes).
 *
 * Chaque demande est d'abord notée dans account_deletion_jobs. Si une étape
 * échoue ou dépasse le temps accordé à la requête, la tâche quotidienne la
 * reprend : c'est ce qui permet de tenir les 30 jours annoncés dans la
 * politique de confidentialité. Toutes les étapes peuvent être rejouées.
 */

const { isMissingSchema } = require("./push-service");

const FILE_BATCH = 500;

function createAccountDeletion({ supabase, logger = console }) {
    async function openJob(userId) {
        const { error } = await supabase
            .from("account_deletion_jobs")
            .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
        if (!error) return true;
        if (!isMissingSchema(error)) throw error;
        logger.warn(
            "[compte] migration 20261214200300_account_deletion_files.sql à appliquer : les fichiers ne seront pas effacés.",
        );
        return false;
    }

    /** Efface les fichiers par paquets. Renvoie true quand il n'en reste plus. */
    async function eraseFiles(userId, deadline) {
        while (Date.now() < deadline) {
            const { data: files, error } = await supabase.rpc("member_storage_files", {
                p_user_id: userId,
                p_limit: FILE_BATCH,
            });
            if (error) throw error;
            if (!files?.length) return true;

            const byBucket = new Map();
            for (const file of files) {
                if (!byBucket.has(file.bucket_id)) byBucket.set(file.bucket_id, []);
                byBucket.get(file.bucket_id).push(file.name);
            }
            let erased = 0;
            for (const [bucket, names] of byBucket) {
                const { data, error: removeError } = await supabase.storage.from(bucket).remove(names);
                if (removeError) throw removeError;
                erased += data?.length || 0;
            }
            // Rien n'a bougé : inutile de redemander la même liste sans fin.
            if (!erased) throw new Error("Aucun fichier effacé alors qu'il en reste.");
        }
        return false;
    }

    async function run(userId, { budgetMs }) {
        const deadline = Date.now() + budgetMs;
        const { error: profileError } = await supabase.from("users").delete().eq("id", userId);
        if (profileError) throw profileError;

        // Les fichiers passent avant le compte de connexion : sur certains
        // projets, celui-ci ne peut pas disparaître tant qu'il possède un fichier.
        let filesError = null;
        let filesDone = false;
        try {
            filesDone = await eraseFiles(userId, deadline);
        } catch (error) {
            filesError = error;
        }

        const { error: authError } = await supabase.auth.admin.deleteUser(userId);
        if (authError && authError.status !== 404 && !/not found/i.test(authError.message || "")) throw authError;
        if (filesError && !isMissingSchema(filesError)) {
            logger.warn("[compte] fichiers à reprendre :", filesError.message || filesError);
        }
        return filesDone;
    }

    const closeJob = (userId) => supabase.from("account_deletion_jobs").delete().eq("user_id", userId);

    /** Demande faite par la personne depuis ses Réglages. */
    async function deleteAccount(userId) {
        const tracked = await openJob(userId);
        const filesDone = await run(userId, { budgetMs: 20000 });
        if (tracked && filesDone) await closeJob(userId);
        return { filesPending: tracked && !filesDone };
    }

    /** Reprise quotidienne des suppressions inachevées. */
    async function resumeDeletions({ budgetMs = 15000 } = {}) {
        const { data: jobs, error } = await supabase
            .from("account_deletion_jobs")
            .select("user_id, attempts")
            .order("requested_at", { ascending: true })
            .limit(20);
        if (error) {
            if (isMissingSchema(error)) return { pending: 0, finished: 0, skipped: true };
            throw error;
        }
        const deadline = Date.now() + budgetMs;
        let finished = 0;
        for (const job of jobs || []) {
            if (Date.now() >= deadline) break;
            try {
                if (await run(job.user_id, { budgetMs: deadline - Date.now() })) {
                    await closeJob(job.user_id);
                    finished += 1;
                    continue;
                }
                await supabase
                    .from("account_deletion_jobs")
                    .update({ attempts: (job.attempts || 0) + 1, last_error: null })
                    .eq("user_id", job.user_id);
            } catch (jobError) {
                logger.error("[compte] suppression à reprendre :", jobError?.message || jobError);
                await supabase
                    .from("account_deletion_jobs")
                    .update({
                        attempts: (job.attempts || 0) + 1,
                        last_error: String(jobError?.message || jobError).slice(0, 300),
                    })
                    .eq("user_id", job.user_id);
            }
        }
        return { pending: (jobs || []).length - finished, finished };
    }

    return { deleteAccount, resumeDeletions };
}

module.exports = { createAccountDeletion };
