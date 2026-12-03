const { firstNonEmpty, imageFields } = require("./adapter-utils");

const ASSIGNED_ISSUES_QUERY = `
    query MyAssignedIssues {
        viewer {
            assignedIssues(first: 20) {
                nodes {
                    id
                    identifier
                    title
                    url
                    updatedAt
                    createdAt
                    state { name }
                    project { name }
                }
            }
        }
    }
`;

async function fetchData(accessToken) {
    if (!accessToken) throw new Error("Linear access token is required.");

    const response = await fetch("https://api.linear.app/graphql", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: ASSIGNED_ISSUES_QUERY }),
        signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
        throw new Error(`Linear issues request failed (${response.status}).`);
    }

    const data = await response.json();
    if (data.errors?.length) {
        throw new Error(`Linear GraphQL request failed: ${data.errors[0].message}`);
    }
    const issues = data.data?.viewer?.assignedIssues?.nodes;
    if (!Array.isArray(issues)) {
        throw new Error("Linear returned an invalid assigned-issues list.");
    }
    return issues;
}

function normalize(issue, userId) {
    const identifier = firstNonEmpty(issue.identifier, issue.id);
    const title = firstNonEmpty(issue.title, "Tâche Linear");
    const state = firstNonEmpty(issue.state?.name);
    const project = firstNonEmpty(issue.project?.name);
    const image = imageFields(null, "linear", identifier);

    return {
        id: issue.id,
        userId,
        source: "linear",
        type: "task_update",
        timestamp: issue.updatedAt || issue.createdAt,
        title: `${identifier} : ${title}`,
        description: [
            state ? `État : ${state}` : null,
            project ? `Projet : ${project}` : null,
        ]
            .filter(Boolean)
            .join(" · "),
        content: {
            identifier,
            url: issue.url,
            project,
            state,
        },
        ...image,
        metadata: {
            skills: ["Linear", "Gestion de projet"],
            relevanceScore: 1,
            isPublic: false,
        },
    };
}

module.exports = { fetchData, normalize };
