const { firstNonEmpty, imageFields } = require("./adapter-utils");

const API_BASE = "https://gitlab.com/api/v4";

function headers(accessToken) {
    return {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
    };
}

async function fetchJson(url, accessToken, label) {
    const response = await fetch(url, {
        headers: headers(accessToken),
        signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
        throw new Error(`GitLab ${label} request failed (${response.status}).`);
    }
    return response.json();
}

async function fetchData(accessToken) {
    if (!accessToken) throw new Error("GitLab access token is required.");

    const user = await fetchJson(`${API_BASE}/user`, accessToken, "user");
    if (!user?.id || !(user.name || user.username)) {
        throw new Error("GitLab returned an invalid user.");
    }

    const projects = await fetchJson(
        `${API_BASE}/users/${encodeURIComponent(user.id)}/projects?visibility=public&order_by=last_activity_at&sort=desc&per_page=20`,
        accessToken,
        "projects",
    );
    if (!Array.isArray(projects)) {
        throw new Error("GitLab returned an invalid project list.");
    }

    const project = projects.find(
        (candidate) => candidate.visibility === "public",
    );
    if (!project) return [];

    const commits = await fetchJson(
        `${API_BASE}/projects/${encodeURIComponent(project.id)}/repository/commits?author=${encodeURIComponent(user.name || user.username)}&per_page=1`,
        accessToken,
        "commits",
    );
    if (!Array.isArray(commits)) {
        throw new Error("GitLab returned an invalid commit list.");
    }
    if (!commits[0]) return [];

    return [
        {
            ...commits[0],
            repository_name: project.path_with_namespace || project.name,
            repository_url: project.web_url,
            repository_avatar_url: project.avatar_url,
        },
    ];
}

function normalize(commit, userId) {
    const repository = firstNonEmpty(
        commit.repository_name,
        "Dépôt GitLab",
    );
    const repositoryUrl = firstNonEmpty(commit.repository_url);
    const commitUrl =
        firstNonEmpty(commit.web_url) ||
        `${repositoryUrl}/-/commit/${encodeURIComponent(commit.id)}`;
    const image = imageFields(
        commit.repository_avatar_url,
        "gitlab",
        repository,
    );

    return {
        id: commit.id,
        userId,
        source: "gitlab",
        type: "commit",
        timestamp: commit.committed_date || commit.authored_date,
        title: `GitLab : ${firstNonEmpty(commit.title, "Commit")}`,
        description: firstNonEmpty(
            commit.title,
            `Mise à jour du dépôt public ${repository}.`,
        ),
        content: {
            repository,
            url: commitUrl,
            repositoryUrl,
        },
        ...image,
        metadata: {
            skills: ["GitLab"],
            relevanceScore: 1,
            isPublic: true,
        },
    };
}

module.exports = { fetchData, normalize };
