const CONTRIBUTIONS_QUERY = `
    query GitHubContributionCalendar($from: DateTime!, $to: DateTime!) {
        viewer {
            login
            contributionsCollection(from: $from, to: $to) {
                contributionCalendar {
                    totalContributions
                    weeks {
                        contributionDays {
                            date
                            contributionCount
                            contributionLevel
                        }
                    }
                }
            }
        }
    }
`;

function normalizeCalendar(viewer) {
    const calendar = viewer?.contributionsCollection?.contributionCalendar;
    if (!calendar || !Array.isArray(calendar.weeks)) {
        throw new Error("GitHub returned an invalid contribution calendar.");
    }

    const levelValues = {
        NONE: 0,
        FIRST_QUARTILE: 1,
        SECOND_QUARTILE: 2,
        THIRD_QUARTILE: 3,
        FOURTH_QUARTILE: 4,
    };
    const weeks = calendar.weeks.map((week) =>
        (week.contributionDays || []).map((day) => ({
            date: day.date,
            count: Math.max(0, Number(day.contributionCount) || 0),
            level: levelValues[day.contributionLevel] || 0,
        })),
    );

    return {
        login: String(viewer.login || ""),
        totalContributions: Number(calendar.totalContributions) || 0,
        weeks,
    };
}

function canViewContributionCalendar({
    isOwner = false,
    visibility = "public",
    graphVisible = true,
    showActivity = true,
    isFollower = false,
} = {}) {
    if (isOwner) return true;
    if (!graphVisible || !showActivity) return false;
    if (visibility === "public") return true;
    return visibility === "followers" && isFollower;
}

async function fetchGitHubContributionCalendar(
    accessToken,
    { now = new Date(), fetchImpl = global.fetch } = {},
) {
    const to = new Date(now);
    const from = new Date(to);
    from.setUTCFullYear(from.getUTCFullYear() - 1);

    const response = await fetchImpl("https://api.github.com/graphql", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
        body: JSON.stringify({
            query: CONTRIBUTIONS_QUERY,
            variables: {
                from: from.toISOString(),
                to: to.toISOString(),
            },
        }),
        signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
        throw new Error(`GitHub contribution request failed (${response.status}).`);
    }

    const result = await response.json();
    if (result.errors?.length) {
        throw new Error("GitHub could not provide the contribution calendar.");
    }

    return normalizeCalendar(result.data?.viewer);
}

module.exports = {
    canViewContributionCalendar,
    fetchGitHubContributionCalendar,
    normalizeCalendar,
};
