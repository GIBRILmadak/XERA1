/**
 * Modération des messages privés signalés. La liste des signalements se lit
 * directement dans la base (règle « super admin » sur dm_reports) ; seule la
 * pièce jointe, rangée dans un espace privé, a besoin du serveur.
 */

const express = require("express");

const LINK_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createModerationRouter({ supabase, authenticateSuperAdmin }) {
    const router = express.Router();

    /** Lien temporaire vers la photo, la vidéo ou l'audio d'un message signalé. */
    router.get("/message-reports/:id/media", async (req, res) => {
        res.set("Cache-Control", "no-store, private");
        try {
            const authResult = await authenticateSuperAdmin(req);
            if (authResult.error) {
                return res.status(authResult.error.status).json({ error: authResult.error.message });
            }
            if (!UUID.test(req.params.id)) return res.status(400).json({ error: "Signalement invalide." });

            const { data: report, error } = await supabase
                .from("dm_reports")
                .select("message_snapshot")
                .eq("id", req.params.id)
                .maybeSingle();
            if (error) throw error;
            const path = report?.message_snapshot?.media_path;
            if (!path) return res.status(404).json({ error: "Ce signalement n’a pas de pièce jointe." });

            const { data, error: linkError } = await supabase.storage
                .from("dm-media")
                .createSignedUrl(path, LINK_SECONDS);
            if (linkError || !data?.signedUrl) {
                return res.status(404).json({ error: "La pièce jointe n’existe plus." });
            }
            return res.json({ url: data.signedUrl, type: report.message_snapshot.media_type || null });
        } catch (error) {
            console.error("Reported media error:", error?.message || error);
            return res.status(500).json({ error: "Pièce jointe indisponible." });
        }
    });

    return router;
}

module.exports = { createModerationRouter };
