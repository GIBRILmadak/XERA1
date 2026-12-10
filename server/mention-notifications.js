const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(status, message) {
    const error = new Error(message);
    error.status = status;
    throw error;
}

/**
 * Creates notifications only from mention metadata on a post the caller owns.
 * The caller never supplies notification recipients or message text.
 */
async function notifyPostMentions({ supabase, contentId, actorId }) {
    if (!UUID.test(String(contentId || ""))) fail(400, "Identifiant de publication invalide.");

    const { data: content, error: contentError } = await supabase
        .from("content")
        .select("id, user_id, page_id, author_type, title, description, metadata, is_deleted")
        .eq("id", contentId)
        .maybeSingle();
    if (contentError) throw contentError;
    if (!content) fail(404, "Publication introuvable.");
    if (content.is_deleted) fail(410, "Cette publication n’est plus disponible.");
    if (String(content.user_id) !== String(actorId)) fail(403, "Vous ne pouvez pas notifier les mentions de cette publication.");

    if (String(content.author_type || "USER").toUpperCase() === "PAGE_PRO") {
        const { data, error } = await supabase
            .from("professional_pages")
            .select("id, owner_id")
            .eq("id", content.page_id)
            .maybeSingle();
        if (error) throw error;
        if (!data || String(data.owner_id) !== String(actorId)) {
            fail(403, "Vous ne pouvez pas notifier les mentions de cette page.");
        }
    }

    const text = `${content.title || ""}\n${content.description || ""}`;
    const mentions = Array.isArray(content.metadata?.mentions) ? content.metadata.mentions.slice(0, 20) : [];
    if (!mentions.length) return { notified: 0 };

    const { data: actorProfile } = await supabase
        .from("users")
        .select("name")
        .eq("id", actorId)
        .maybeSingle();
    const actorName = String(actorProfile?.name || "Un membre").trim() || "Un membre";
    const recipients = new Map();

    for (const mention of mentions) {
        const type = String(mention?.type || "");
        const targetId = String(mention?.id || "");
        const token = String(mention?.token || "").trim();
        if (!UUID.test(targetId) || !token.startsWith("@") || !text.includes(token)) continue;

        if (type === "user") {
            const { data: target, error } = await supabase
                .from("users")
                .select("id, name")
                .eq("id", targetId)
                .maybeSingle();
            if (error) throw error;
            if (!target || token !== `@${target.name || ""}` || String(target.id) === String(actorId)) continue;
            recipients.set(String(target.id), { id: target.id, targetId: target.id, type, name: target.name || "" });
        } else if (type === "page") {
            const { data: page, error } = await supabase
                .from("professional_pages")
                .select("id, name, owner_id")
                .eq("id", targetId)
                .maybeSingle();
            if (error) throw error;
            if (!page || !page.owner_id || token !== `@${page.name || ""}` || String(page.owner_id) === String(actorId)) continue;
            recipients.set(String(page.owner_id), { id: page.owner_id, targetId: page.id, type, name: page.name || "" });
        }
    }

    const link = `/share/${content.id}`;
    const postTitle = String(content.title || "").trim().slice(0, 90);
    let notified = 0;
    for (const recipient of recipients.values()) {
        const { data: existing, error: existingError } = await supabase
            .from("notifications")
            .select("id")
            .eq("user_id", recipient.id)
            .eq("type", "mention")
            .eq("link", link)
            .limit(1);
        if (existingError) throw existingError;
        if (existing?.length) continue;

        const message = recipient.type === "page"
            ? `${actorName} a mentionné votre Page Pro « ${recipient.name} » dans une publication${postTitle ? ` : « ${postTitle} »` : ""}.`
            : `${actorName} vous a mentionné dans une publication${postTitle ? ` : « ${postTitle} »` : ""}.`;
        const payload = {
            user_id: recipient.id,
            type: "mention",
            message,
            link,
            read: false,
            actor_id: actorId,
            metadata: { content_id: content.id, target_type: recipient.type, target_id: recipient.targetId },
            dedupe_key: `mention:${content.id}:${recipient.id}`,
        };
        let { error: insertError } = await supabase.from("notifications").insert(payload);
        if (insertError?.code === "23505") continue;

        if (insertError && /dedupe_key|metadata|actor_id/i.test(String(insertError.message || ""))) {
            const fallback = { ...payload };
            if (/dedupe_key/i.test(insertError.message || "")) delete fallback.dedupe_key;
            if (/metadata/i.test(insertError.message || "")) delete fallback.metadata;
            if (/actor_id/i.test(insertError.message || "")) delete fallback.actor_id;
            ({ error: insertError } = await supabase.from("notifications").insert(fallback));
            if (insertError?.code === "23505") continue;
        }
        if (insertError) throw insertError;
        notified += 1;
    }
    return { notified };
}

module.exports = { notifyPostMentions };
