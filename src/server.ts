import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

function getApiKey(): string {
  const value = process.env.YOUTUBE_API_KEY;
  if (!value) {
    console.error("Missing YOUTUBE_API_KEY");
    process.exit(1);
  }
  return value;
}

const apiKey = getApiKey();

const server = new McpServer({
  name: "youtube-channel-mcp",
  version: "0.1.0"
});

async function youtube<T>(endpoint: string, params: Record<string, string>) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [key, value] of Object.entries({ ...params, key: apiKey })) {
    url.searchParams.set(key, value);
  }

  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`YouTube API error ${res.status}: ${text}`);
  }

  return res.json() as Promise<T>;
}

function parseChannelUrl(input: string) {
  const url = assertYouTubeUrl(input);

  const parts = url.pathname.split("/").filter(Boolean);
  const first = parts[0] || "";

  if (first.startsWith("@")) {
    return { type: "handle" as const, value: first.slice(1) };
  }

  if (first === "channel" && parts[1]) {
    return { type: "channelId" as const, value: parts[1] };
  }

  if (first === "user" && parts[1]) {
    return { type: "forUsername" as const, value: parts[1] };
  }

  throw new Error("Unsupported YouTube channel URL format");
}

type ChannelItem = {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    customUrl?: string;
    publishedAt?: string;
    thumbnails?: Record<string, { url: string; width?: number; height?: number }>;
  };
  statistics?: {
    subscriberCount?: string;
    videoCount?: string;
    viewCount?: string;
  };
  contentDetails?: {
    relatedPlaylists?: {
      uploads?: string;
    };
  };
};

type ChannelsResponse = {
  items?: ChannelItem[];
};

type PlaylistItemsResponse = {
  items?: Array<{
    snippet?: {
      title?: string;
      description?: string;
      publishedAt?: string;
      channelTitle?: string;
      resourceId?: { videoId?: string };
      thumbnails?: Record<string, { url: string; width?: number; height?: number }>;
    };
  }>;
};

type VideoItem = {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    publishedAt?: string;
    channelTitle?: string;
    tags?: string[];
    categoryId?: string;
    thumbnails?: Record<string, { url: string; width?: number; height?: number }>;
  };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
  contentDetails?: {
    duration?: string;
  };
};

type VideosResponse = {
  items?: VideoItem[];
};

function jsonContent(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2)
      }
    ]
  };
}

function isYouTubeHost(hostname: string) {
  const host = hostname.toLowerCase();
  return (
    host === "youtube.com" ||
    host === "www.youtube.com" ||
    host === "m.youtube.com" ||
    host === "youtu.be" ||
    host.endsWith(".youtube.com")
  );
}

function assertYouTubeUrl(input: string) {
  const url = new URL(input);
  if (!isYouTubeHost(url.hostname)) {
    throw new Error("URL must be a valid YouTube channel URL");
  }
  return url;
}

async function safeTool<T>(fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown server error";
    return jsonContent({
      error: true,
      message
    });
  }
}

async function getRecentChannelSnippets(url: string, limit: number) {
  const channel = await resolveChannel(url);

  if (!channel.uploadsPlaylistId) {
    throw new Error("Channel uploads playlist not found");
  }

  const data = await youtube<PlaylistItemsResponse>("playlistItems", {
    part: "snippet",
    playlistId: channel.uploadsPlaylistId,
    maxResults: String(limit)
  });

  const videos = (data.items ?? []).map((item) => ({
    title: item.snippet?.title ?? "",
    publishedAt: item.snippet?.publishedAt ?? "",
    videoId: item.snippet?.resourceId?.videoId ?? "",
    videoUrl: item.snippet?.resourceId?.videoId
      ? `https://www.youtube.com/watch?v=${item.snippet.resourceId.videoId}`
      : "",
    thumbnails: item.snippet?.thumbnails ?? {},
    description: item.snippet?.description ?? ""
  }));

  return { channel, videos };
}

async function resolveChannel(url: string) {
  const parsed = parseChannelUrl(url);

  let data: ChannelsResponse;

  if (parsed.type === "channelId") {
    data = await youtube<ChannelsResponse>("channels", {
      part: "snippet,statistics,contentDetails",
      id: parsed.value
    });
  } else if (parsed.type === "forUsername") {
    data = await youtube<ChannelsResponse>("channels", {
      part: "snippet,statistics,contentDetails",
      forUsername: parsed.value
    });
  } else {
    data = await youtube<ChannelsResponse>("channels", {
      part: "snippet,statistics,contentDetails",
      forHandle: parsed.value
    });
  }

  const channel = data.items?.[0];
  if (!channel) {
    throw new Error("Channel not found");
  }

  return {
    channelId: channel.id,
    title: channel.snippet?.title ?? "",
    description: channel.snippet?.description ?? "",
    customUrl: channel.snippet?.customUrl ?? "",
    publishedAt: channel.snippet?.publishedAt ?? "",
    thumbnails: channel.snippet?.thumbnails ?? {},
    subscriberCount: channel.statistics?.subscriberCount ?? "",
    videoCount: channel.statistics?.videoCount ?? "",
    viewCount: channel.statistics?.viewCount ?? "",
    uploadsPlaylistId: channel.contentDetails?.relatedPlaylists?.uploads ?? ""
  };
}

async function getRecentChannelVideos(url: string, limit: number) {
  const { channel, videos: basicVideos } = await getRecentChannelSnippets(url, limit);

  const validVideos = basicVideos.filter((v) => v.videoId);
  const ids = validVideos.map((v) => v.videoId).join(",");

  if (!ids) {
    return { channel, videos: [] };
  }

  const videoDetails = await youtube<VideosResponse>("videos", {
    part: "snippet,statistics,contentDetails",
    id: ids
  });

  const detailsMap = new Map(
    (videoDetails.items ?? []).map((item) => [item.id, item])
  );

  const videos = validVideos.map((video) => {
    const detail = detailsMap.get(video.videoId);

    return {
      ...video,
      tags: detail?.snippet?.tags ?? [],
      categoryId: detail?.snippet?.categoryId ?? "",
      viewCount: Number(detail?.statistics?.viewCount ?? 0),
      likeCount: Number(detail?.statistics?.likeCount ?? 0),
      commentCount: Number(detail?.statistics?.commentCount ?? 0),
      duration: detail?.contentDetails?.duration ?? ""
    };
  });

  return { channel, videos };
}

const VIOLENT_VERBS = [
  "DESTROZA", "APLASTA", "HUNDE", "REVIENTA", "ESTALLA",
  "BOMBAZO", "FILTRACIÓN", "ARRUINADO", "INCENDIADO"
];

const ANTAGONISTS = [
  "ALBON", "LAWSON", "OCON", "SAINZ", "BRIATORE", "GASLY",
  "PÉREZ", "CHECO", "VOWLES", "RED BULL", "WILLIAMS", "ALPINE"
];

function analyzeTitlePatterns(title: string) {
  const upper = title.toUpperCase();

  return {
    hasColapinto: upper.includes("COLAPINTO"),
    usesViolentVerb: VIOLENT_VERBS.some((verb) => upper.includes(verb)),
    hasAntagonist: ANTAGONISTS.some((name) => upper.includes(name)),
    hasDoubleStory: upper.includes(",") || upper.includes("|") || upper.includes(":"),
    isAllCaps: title === upper
  };
}

const COMPETITOR_PRIORITY_TOPICS = [
  "colapinto",
  "lawson",
  "albon",
  "ocon",
  "gasly",
  "briatore",
  "sainz",
  "red bull",
  "williams",
  "alpine",
  "fia",
  "mercado",
  "contrato",
  "rumor",
  "filtración",
  "sabotaje",
  "traición"
];

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length % 2 === 0
    ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
    : sorted[Math.floor(sorted.length / 2)];
}

function average(values: number[]) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function normalizeTag(tag: string) {
  return tag.trim().toLowerCase();
}

function hourFromDate(dateStr: string) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return d.getUTCHours();
}

function dayFromDate(dateStr: string) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return d.getUTCDay();
}

function topicMatches(title: string, description: string, tags: string[], topic: string) {
  const haystack = `${title} ${description} ${(tags ?? []).join(" ")}`.toLowerCase();
  return haystack.includes(topic.toLowerCase());
}

function buildCompetitiveSummary(videos: Array<{
  title: string;
  description: string;
  tags: string[];
  viewCount: number;
  likeCount: number;
  commentCount: number;
  publishedAt: string;
  duration: string;
}>) {
  const medianViews = median(videos.map(v => v.viewCount));
  const avgViews = average(videos.map(v => v.viewCount));

  const enriched = videos.map((video) => {
    const titlePatterns = analyzeTitlePatterns(video.title);
    const relativeScore = medianViews > 0 ? video.viewCount / medianViews : 0;
    const engagementRate =
      video.viewCount > 0 ? (video.likeCount + video.commentCount) / video.viewCount : 0;

    return {
      ...video,
      titlePatterns,
      relativeScore: Number(relativeScore.toFixed(2)),
      engagementRate: Number(engagementRate.toFixed(4))
    };
  });

  return { medianViews, avgViews, enriched };
}

function buildWinnerPool(urls: string[], limit: number) {
  return Promise.all(
    urls.map(async (url) => {
      const { channel, videos } = await getRecentChannelVideos(url, limit);
      const { enriched } = buildCompetitiveSummary(videos);
      return enriched.map((video) => ({
        competitor: channel.title,
        title: video.title,
        description: video.description,
        tags: video.tags,
        viewCount: video.viewCount,
        likeCount: video.likeCount,
        commentCount: video.commentCount,
        publishedAt: video.publishedAt,
        duration: video.duration,
        relativeScore: video.relativeScore,
        titlePatterns: video.titlePatterns
      }));
    })
  ).then((groups) =>
    groups
      .flat()
      .filter((v) => v.relativeScore >= 1.2)
      .sort((a, b) => b.relativeScore - a.relativeScore)
  );
}

function pickTopicForVideo(video: {
  title: string;
  description: string;
  tags: string[];
}) {
  const matches = COMPETITOR_PRIORITY_TOPICS.filter((topic) =>
    topicMatches(video.title, video.description, video.tags, topic)
  );
  return matches[0] ?? "colapinto";
}

function pickAntagonistsForTopic(topic: string) {
  const map: Record<string, string[]> = {
    colapinto: ["LAWSON", "ALBON", "OCON", "GASLY", "BRIATORE"],
    lawson: ["LAWSON", "RED BULL", "MARKO"],
    albon: ["ALBON", "WILLIAMS", "VOWLES"],
    ocon: ["OCON", "ALPINE", "BRIATORE"],
    gasly: ["GASLY", "ALPINE", "OCON"],
    briatore: ["BRIATORE", "ALPINE", "GASLY"],
    sainz: ["SAINZ", "WILLIAMS", "FERRARI"],
    "red bull": ["RED BULL", "MARKO", "LAWSON"],
    williams: ["WILLIAMS", "ALBON", "VOWLES"],
    alpine: ["ALPINE", "GASLY", "OCON", "BRIATORE"],
    fia: ["FIA", "DIRECCIÓN DE CARRERA", "PADDOCK"],
    mercado: ["BRIATORE", "RED BULL", "WILLIAMS"],
    contrato: ["BRIATORE", "WILLIAMS", "RED BULL"],
    rumor: ["PADDOCK", "PRENSA", "EQUIPO"],
    filtración: ["PADDOCK", "EQUIPO", "FIA"],
    sabotaje: ["ALPINE", "EQUIPO", "PADDOCK"],
    traición: ["EQUIPO", "PADDOCK", "BRIATORE"]
  };

  return map[topic] ?? ["LAWSON", "GASLY", "BRIATORE"];
}

function dedupeTitles(items: Array<{ suggestedTitleTemplate: string }>) {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.suggestedTitleTemplate)) return false;
    seen.add(item.suggestedTitleTemplate);
    return true;
  });
}

const BASE_F1_ARGENTA_TAGS = [
  "franco colapinto",
  "colapinto",
  "f1",
  "formula 1",
  "f1 argentina",
  "f1 en español",
  "colapinto f1",
  "colapinto noticias",
  "gran premio f1",
  "qualy f1",
  "carrera f1",
  "libres f1",
  "alpine f1",
  "williams f1",
  "mercado de pilotos f1"
];

export function createServer() {
  const server = new McpServer({
    name: "youtube-channel-mcp",
    version: "0.1.0"
  });

  server.registerTool(
  "resolve_channel_url",
  {
    description:
      "Resolve a YouTube channel URL and return normalized channel metadata: channel ID, title, description, thumbnails, subscriber count, total views, total video count, and uploads playlist ID.",
    inputSchema: {
      url: z.string().url().describe("Full YouTube channel URL. Accepts @handle, /channel/ID, or /user/ formats.")
    }
  },
  async ({ url }) =>
    safeTool(async () => {
      const channel = await resolveChannel(url);
      return jsonContent(channel);
    })
);

server.registerTool(
  "get_channel_recent_videos",
  {
    description:
      "Return a channel summary and its most recent uploaded videos with titles, publish dates, video URLs, thumbnails, and descriptions.",
    inputSchema: {
      url: z.string().url().describe("Full YouTube channel URL."),
      limit: z.number().int().min(1).max(20).default(8).describe("Number of recent videos to return, between 1 and 20.")
    }
  },
  async ({ url, limit }) =>
    safeTool(async () => {
      const { channel, videos } = await getRecentChannelSnippets(url, limit);

      return jsonContent({
        channel: {
          channelId: channel.channelId,
          title: channel.title,
          subscriberCount: channel.subscriberCount,
          videoCount: channel.videoCount,
          viewCount: channel.viewCount
        },
        videos
      });
    })
);

server.registerTool(
  "get_channel_overview",
  {
    description:
      "Get a high-level overview of a YouTube channel: core metadata plus recent videos with links and thumbnails. Use this as a first look at any channel.",
    inputSchema: {
      url: z.string().url().describe("Full YouTube channel URL."),
      limit: z.number().int().min(1).max(20).default(8).describe("Number of recent videos to include, between 1 and 20.")
    }
  },
  async ({ url, limit }) =>
    safeTool(async () => {
      const { channel, videos: rawVideos } = await getRecentChannelSnippets(url, limit);

      const videos = rawVideos.map((item) => ({
        title: item.title,
        publishedAt: item.publishedAt,
        videoId: item.videoId,
        videoUrl: item.videoUrl,
        thumbnail:
          item.thumbnails?.high?.url ??
          item.thumbnails?.medium?.url ??
          item.thumbnails?.default?.url ??
          ""
      }));

      return jsonContent({
        channel: {
          channelId: channel.channelId,
          title: channel.title,
          description: channel.description,
          customUrl: channel.customUrl,
          publishedAt: channel.publishedAt,
          subscriberCount: channel.subscriberCount,
          videoCount: channel.videoCount,
          viewCount: channel.viewCount,
          thumbnail:
            channel.thumbnails?.high?.url ??
            channel.thumbnails?.medium?.url ??
            channel.thumbnails?.default?.url ??
            ""
        },
        recentVideos: videos
      });
    })
);

server.registerTool(
  "get_channel_video_stats",
  {
    description:
      "Return recent uploaded videos for a YouTube channel enriched with statistics: view count, like count, comment count, tags, engagement rate, category, and duration.",
    inputSchema: {
      url: z.string().url().describe("Full YouTube channel URL."),
      limit: z.number().int().min(1).max(20).default(10).describe("Number of recent videos to analyze, between 1 and 20.")
    }
  },
  async ({ url, limit }) => {
    return safeTool(async () => {
      const { channel, videos } = await getRecentChannelVideos(url, limit);

      return jsonContent({
        channel: {
          channelId: channel.channelId,
          title: channel.title,
          subscriberCount: channel.subscriberCount,
          videoCount: channel.videoCount,
          viewCount: channel.viewCount
        },
        videos
      });
    });
  }
);

server.registerTool(
  "find_breakout_videos",
  {
    description:
      "Identify breakout videos in a channel by comparing each recent video's view count against the channel's recent median. Videos scoring 1.5x or more above median are flagged as breakouts.",
    inputSchema: {
      url: z.string().url().describe("Full YouTube channel URL."),
      limit: z.number().int().min(5).max(20).default(12).describe("Number of recent videos to evaluate, between 5 and 20.")
    }
  },
  async ({ url, limit }) => {
    return safeTool(async () => {
      const { channel, videos } = await getRecentChannelVideos(url, limit);

      if (!videos.length) {
        return jsonContent({ channel: channel.title, breakoutVideos: [] });
      }

      const sortedViews = videos.map((v) => v.viewCount).sort((a, b) => a - b);
      const medianViews =
        sortedViews.length % 2 === 0
          ? (sortedViews[sortedViews.length / 2 - 1] + sortedViews[sortedViews.length / 2]) / 2
          : sortedViews[Math.floor(sortedViews.length / 2)];

      const breakoutVideos = videos
        .map((video) => {
          const relativeScore = medianViews > 0 ? video.viewCount / medianViews : 0;
          const engagementScore =
            video.viewCount > 0 ? (video.likeCount + video.commentCount) / video.viewCount : 0;

          return {
            ...video,
            relativeScore: Number(relativeScore.toFixed(2)),
            engagementScore: Number(engagementScore.toFixed(4)),
            isBreakout: relativeScore >= 1.5
          };
        })
        .sort((a, b) => b.relativeScore - a.relativeScore);

      return jsonContent({
        channel: { title: channel.title, channelId: channel.channelId },
        baseline: { medianViews },
        breakoutVideos
      });
    });
  }
);

server.registerTool(
  "competitive_channel_brief_for_f1_argenta",
  {
    description:
      "Generate a competitive brief for F1 Argenta from a single competitor channel. Returns top-performing videos, repeated tags, title pattern stats, and editorial recommendations adapted to F1 Argenta's Colapinto-first content strategy.",
    inputSchema: {
      url: z.string().url().describe("Full YouTube channel URL of the competitor to analyze."),
      limit: z.number().int().min(5).max(20).default(12).describe("Number of recent videos to inspect, between 5 and 20.")
    }
  },
  async ({ url, limit }) => {
    return safeTool(async () => {
      const { channel, videos } = await getRecentChannelVideos(url, limit);

      const sortedViews = videos.map((v) => v.viewCount).sort((a, b) => a - b);
      const medianViews =
        sortedViews.length % 2 === 0
          ? (sortedViews[sortedViews.length / 2 - 1] + sortedViews[sortedViews.length / 2]) / 2
          : sortedViews[Math.floor(sortedViews.length / 2)] ?? 0;

      const enriched = videos.map((video) => {
        const titlePatterns = analyzeTitlePatterns(video.title);
        const relativeScore = medianViews > 0 ? video.viewCount / medianViews : 0;

        return {
          ...video,
          relativeScore: Number(relativeScore.toFixed(2)),
          titlePatterns
        };
      });

      const topVideos = [...enriched]
        .sort((a, b) => b.relativeScore - a.relativeScore)
        .slice(0, 5);

      const repeatedTags = Object.entries(
        enriched.flatMap((v) => v.tags).reduce<Record<string, number>>((acc, tag) => {
          const key = tag.toLowerCase();
          acc[key] = (acc[key] ?? 0) + 1;
          return acc;
        }, {})
      )
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([tag, count]) => ({ tag, count }));

      const summary = {
        competitor: {
          channelId: channel.channelId,
          title: channel.title,
          subscriberCount: channel.subscriberCount
        },
        baseline: {
          medianViews
        },
        topVideos,
        repeatedTags,
        insights: {
          colapintoHeavyVideos: enriched.filter((v) => v.titlePatterns.hasColapinto).length,
          violentVerbVideos: enriched.filter((v) => v.titlePatterns.usesViolentVerb).length,
          antagonistVideos: enriched.filter((v) => v.titlePatterns.hasAntagonist).length,
          doubleStoryVideos: enriched.filter((v) => v.titlePatterns.hasDoubleStory).length
        },
        recommendationsForF1Argenta: [
          "Priorizar títulos con Colapinto + antagonista + consecuencia fuerte.",
          "Replicar formatos que superen 1.5x la mediana reciente del competidor.",
          "Extraer tags repetidos del competidor y combinarlos con keywords propias de Colapinto/F1 Argenta.",
          "Dar prioridad editorial a videos publicados en las últimas 24-72h con patrón de conflicto."
        ]
      };

      return jsonContent(summary);
    });
  }
);

server.registerTool(
  "compare_competitors_for_f1_argenta",
  {
    description:
      "Compare two to five competitor YouTube channels for F1 Argenta. Returns per-channel metrics: median views, average engagement rate, title pattern counts, and top 3 performers per channel.",
    inputSchema: {
      urls: z.array(z.string().url()).min(2).max(5).describe("List of 2 to 5 competitor YouTube channel URLs to compare."),
      limit: z.number().int().min(5).max(20).default(12).describe("Number of recent videos to inspect per channel, between 5 and 20.")
    }
  },
  async ({ urls, limit }) => {
    return safeTool(async () => {
      const results = [];

      for (const url of urls) {
        const { channel, videos } = await getRecentChannelVideos(url, limit);
        const { medianViews, avgViews, enriched } = buildCompetitiveSummary(videos);

        results.push({
          competitor: {
            channelId: channel.channelId,
            title: channel.title,
            subscriberCount: channel.subscriberCount
          },
          metrics: {
            medianViews,
            avgViews,
            totalRecentViews: videos.reduce((sum, v) => sum + v.viewCount, 0),
            avgEngagementRate: Number(
              average(
                enriched.map((v) =>
                  v.viewCount > 0 ? (v.likeCount + v.commentCount) / v.viewCount : 0
                )
              ).toFixed(4)
            )
          },
          patterns: {
            colapintoHeavy: enriched.filter((v) => v.titlePatterns.hasColapinto).length,
            violentVerb: enriched.filter((v) => v.titlePatterns.usesViolentVerb).length,
            antagonist: enriched.filter((v) => v.titlePatterns.hasAntagonist).length,
            doubleStory: enriched.filter((v) => v.titlePatterns.hasDoubleStory).length,
            allCaps: enriched.filter((v) => v.titlePatterns.isAllCaps).length
          },
          topPerformers: enriched
            .sort((a, b) => b.relativeScore - a.relativeScore)
            .slice(0, 3)
            .map((v) => ({
              title: v.title,
              publishedAt: v.publishedAt,
              viewCount: v.viewCount,
              relativeScore: v.relativeScore
            }))
        });
      }

      return jsonContent({ competitors: results });
    });
  }
);

server.registerTool(
  "recommend_video_ideas_for_f1_argenta",
  {
    description:
      "Recommend editorial video ideas for F1 Argenta based on strong recent topics across one or more competitor channels. Returns ranked topic ideas with suggested title formulas, content angles, and tags.",
    inputSchema: {
      urls: z.array(z.string().url()).min(1).max(5).describe("Competitor YouTube channel URLs to scan."),
      limit: z.number().int().min(5).max(20).default(12).describe("Number of recent videos to inspect per channel, between 5 and 20."),
      ideasCount: z.number().int().min(3).max(10).default(5).describe("Number of editorial ideas to return, between 3 and 10.")
    }
  },
  async ({ urls, limit, ideasCount }) => {
    return safeTool(async () => {
      const allVideos: Array<{
        competitor: string;
        title: string;
        description: string;
        tags: string[];
        viewCount: number;
        likeCount: number;
        commentCount: number;
        publishedAt: string;
        relativeScore: number;
        titlePatterns: ReturnType<typeof analyzeTitlePatterns>;
      }> = [];

      for (const url of urls) {
        const { channel, videos } = await getRecentChannelVideos(url, limit);
        const { enriched } = buildCompetitiveSummary(videos);

        for (const video of enriched) {
          allVideos.push({
            competitor: channel.title,
            title: video.title,
            description: video.description,
            tags: video.tags,
            viewCount: video.viewCount,
            likeCount: video.likeCount,
            commentCount: video.commentCount,
            publishedAt: video.publishedAt,
            relativeScore: video.relativeScore,
            titlePatterns: video.titlePatterns
          });
        }
      }

      const winners = allVideos
        .filter((v) => v.relativeScore >= 1.2)
        .sort((a, b) => b.relativeScore - a.relativeScore)
        .slice(0, Math.max(ideasCount * 2, 8));

      const topicScores = COMPETITOR_PRIORITY_TOPICS.map((topic) => {
        const matches = winners.filter((video) =>
          topicMatches(video.title, video.description, video.tags, topic)
        );

        return {
          topic,
          count: matches.length,
          avgRelativeScore: Number(average(matches.map((m) => m.relativeScore)).toFixed(2)),
          examples: matches.slice(0, 2).map((m) => m.title)
        };
      })
        .filter((t) => t.count > 0)
        .sort((a, b) => b.avgRelativeScore - a.avgRelativeScore || b.count - a.count);

      const ideas = topicScores.slice(0, ideasCount).map((topic, index) => ({
        rank: index + 1,
        topic: topic.topic,
        whyNow: `Tema detectado en videos de competidores con rendimiento relativo alto (${topic.avgRelativeScore}x sobre mediana reciente).`,
        competitorExamples: topic.examples,
        suggestedTitleFormula:
          topic.topic === "colapinto"
            ? "COLAPINTO + VERBO BRUTAL + ANTAGONISTA + CONSECUENCIA"
            : "ÚLTIMA HORA / FILTRACIÓN + REVELACIÓN + REACCIÓN",
        suggestedAngleForF1Argenta:
          `Llevar el tema "${topic.topic}" al universo Colapinto/F1 Argenta con tono rioplatense, conflicto claro y consecuencia fuerte.`,
        suggestedTags: [
          "franco colapinto",
          `colapinto ${topic.topic}`,
          "f1 argentina",
          "f1 en español",
          topic.topic
        ]
      }));

      return jsonContent({ ideas, scannedVideos: allVideos.length });
    });
  }
);

server.registerTool(
  "extract_title_formulas",
  {
    description:
      "Extract title structure patterns from a competitor's recent videos. Returns per-video pattern analysis: Colapinto mentions, violent verbs, antagonist presence, double-story structure, and all-caps usage.",
    inputSchema: {
      url: z.string().url().describe("Full YouTube channel URL of the competitor."),
      limit: z.number().int().min(5).max(20).default(12).describe("Number of recent videos to analyze, between 5 and 20.")
    }
  },
  async ({ url, limit }) => {
    return safeTool(async () => {
      const { channel, videos } = await getRecentChannelVideos(url, limit);
      const { enriched } = buildCompetitiveSummary(videos);

      const formulas = enriched.map((video) => ({
        title: video.title,
        relativeScore: video.relativeScore,
        pattern: {
          hasColapinto: video.titlePatterns.hasColapinto,
          usesViolentVerb: video.titlePatterns.usesViolentVerb,
          hasAntagonist: video.titlePatterns.hasAntagonist,
          hasDoubleStory: video.titlePatterns.hasDoubleStory,
          isAllCaps: video.titlePatterns.isAllCaps
        }
      }));

      return jsonContent({ competitor: channel.title, formulas });
    });
  }
);

server.registerTool(
  "get_upload_timing_pattern",
  {
    description:
      "Analyze when a competitor channel tends to publish videos. Returns upload frequency grouped by UTC hour and UTC weekday, useful for planning F1 Argenta's publication schedule.",
    inputSchema: {
      url: z.string().url().describe("Full YouTube channel URL of the competitor."),
      limit: z.number().int().min(5).max(20).default(12).describe("Number of recent videos to analyze, between 5 and 20.")
    }
  },
  async ({ url, limit }) => {
    return safeTool(async () => {
      const { channel, videos } = await getRecentChannelVideos(url, limit);

      const byHour: Record<string, number> = {};
      const byDay: Record<string, number> = {};

      for (const video of videos) {
        const hour = hourFromDate(video.publishedAt);
        const day = dayFromDate(video.publishedAt);

        if (hour !== null) byHour[String(hour)] = (byHour[String(hour)] ?? 0) + 1;
        if (day !== null) byDay[String(day)] = (byDay[String(day)] ?? 0) + 1;
      }

      return jsonContent({
        competitor: channel.title,
        uploadsByUtcHour: byHour,
        uploadsByUtcDay: byDay
      });
    });
  }
);

server.registerTool(
  "get_competitor_topic_heatmap",
  {
    description:
      "Measure which F1 Argenta priority topics appear most in a competitor's recent videos and how strongly those videos perform. Returns a ranked topic heatmap with video count and average relative score per topic.",
    inputSchema: {
      url: z.string().url().describe("Full YouTube channel URL of the competitor."),
      limit: z.number().int().min(5).max(20).default(12).describe("Number of recent videos to scan, between 5 and 20.")
    }
  },
  async ({ url, limit }) => {
    return safeTool(async () => {
      const { channel, videos } = await getRecentChannelVideos(url, limit);
      const { enriched } = buildCompetitiveSummary(videos);

      const topics = COMPETITOR_PRIORITY_TOPICS.map((topic) => {
        const matches = enriched.filter((video) =>
          topicMatches(video.title, video.description, video.tags, topic)
        );

        return {
          topic,
          videoCount: matches.length,
          avgRelativeScore: Number(average(matches.map((m) => m.relativeScore)).toFixed(2)),
          examples: matches.slice(0, 3).map((m) => m.title)
        };
      }).filter((t) => t.videoCount > 0);

      return jsonContent({ competitor: channel.title, topics });
    });
  }
);

server.registerTool(
  "get_competitor_gap_opportunities",
  {
    description:
      "Find topic-level competitive gaps across multiple channels. Shows which competitor dominates each F1 Argenta priority topic and with what relative strength, helping prioritize where to compete or copy format.",
    inputSchema: {
      urls: z.array(z.string().url()).min(2).max(5).describe("List of 2 to 5 competitor YouTube channel URLs to compare."),
      limit: z.number().int().min(5).max(20).default(12).describe("Number of recent videos to inspect per channel, between 5 and 20.")
    }
  },
  async ({ urls, limit }) => {
    return safeTool(async () => {
      const topicCoverage: Record<string, Array<{ competitor: string; avgRelativeScore: number; count: number }>> = {};

      for (const url of urls) {
        const { channel, videos } = await getRecentChannelVideos(url, limit);
        const { enriched } = buildCompetitiveSummary(videos);

        for (const topic of COMPETITOR_PRIORITY_TOPICS) {
          const matches = enriched.filter((video) =>
            topicMatches(video.title, video.description, video.tags, topic)
          );

          if (!matches.length) continue;

          topicCoverage[topic] ??= [];
          topicCoverage[topic].push({
            competitor: channel.title,
            avgRelativeScore: Number(average(matches.map((m) => m.relativeScore)).toFixed(2)),
            count: matches.length
          });
        }
      }

      const opportunities = Object.entries(topicCoverage)
        .map(([topic, competitors]) => ({
          topic,
          competitors,
          strongestCompetitor: [...competitors].sort((a, b) => b.avgRelativeScore - a.avgRelativeScore)[0]
        }))
        .sort((a, b) => b.strongestCompetitor.avgRelativeScore - a.strongestCompetitor.avgRelativeScore);

      return jsonContent({ opportunities });
    });
  }
);

server.registerTool(
  "generate_titles_for_f1_argenta_from_competitors",
  {
    description:
      "Generate title ideas for F1 Argenta based on high-performing competitor videos. Uses detected topic and antagonist per video to produce conflict-driven, Colapinto-first title templates with the channel's rioplatense tone.",
    inputSchema: {
      urls: z.array(z.string().url()).min(1).max(5).describe("Competitor YouTube channel URLs to scan."),
      limit: z.number().int().min(5).max(30).default(20).describe("Number of recent videos to inspect per channel, between 5 and 30."),
      ideasCount: z.number().int().min(3).max(15).default(8).describe("Number of title ideas to generate, between 3 and 15.")
    }
  },
  async ({ urls, limit, ideasCount }) => {
    return safeTool(async () => {
      const winners = await buildWinnerPool(urls, limit);

      const rawIdeas = winners.slice(0, Math.max(ideasCount * 2, 12)).map((video, index) => {
        const topic = pickTopicForVideo(video);
        const antagonists = pickAntagonistsForTopic(topic);
        const antagonist = antagonists[index % antagonists.length] ?? "LAWSON";

        const formulas = [
          `COLAPINTO DESTROZA A ${antagonist} Y DEJA UNA IMAGEN QUE SACUDE A TODO EL PADDOCK`,
          `¡¡ESTALLA LA F1!! AFIRMAN QUE COLAPINTO PUEDE COMPLICAR EL FUTURO DE ${antagonist}`,
          `ÚLTIMA HORA: ${antagonist} QUEDA EN EL CENTRO DEL ESCÁNDALO Y COLAPINTO SALE FORTALECIDO`,
          `F1 AL ROJO VIVO: COLAPINTO GOLPEA DONDE MÁS DUELE Y ${antagonist} QUEDA CONTRA LAS CUERDAS`,
          `BOMBAZO EN LA F1: COLAPINTO CAMBIA TODO Y ${antagonist} YA NO PUEDE ESCONDERSE`
        ];

        const suggestedTitleTemplate = formulas[index % formulas.length];

        return {
          rank: index + 1,
          topic,
          antagonist,
          fromCompetitor: video.competitor,
          sourceTitle: video.title,
          sourceRelativeScore: video.relativeScore,
          suggestedTitleTemplate,
          notes:
            "Ajustar GP, circuito o contexto del día; mantener conflicto claro, tono urgente y enfoque pro-Colapinto."
        };
      });

      const deduped = dedupeTitles(rawIdeas).slice(0, ideasCount).map((item, index) => ({
        ...item,
        rank: index + 1
      }));

      return jsonContent({ ideasCount: deduped.length, ideas: deduped });
    });
  }
);

server.registerTool(
  "generate_tags_for_f1_argenta_from_competitors",
  {
    description:
      "Generate recommended tag sets for F1 Argenta by combining the channel's base tags with high-performing competitor tags and detected priority topics. Returns one tag list per idea, ready to paste into YouTube.",
    inputSchema: {
      urls: z.array(z.string().url()).min(1).max(5).describe("Competitor YouTube channel URLs to scan."),
      limit: z.number().int().min(5).max(30).default(20).describe("Number of recent videos to inspect per channel, between 5 and 30."),
      ideasCount: z.number().int().min(3).max(15).default(8).describe("Number of tag sets to return, between 3 and 15.")
    }
  },
  async ({ urls, limit, ideasCount }) => {
    return safeTool(async () => {
      const allVideos: Array<{
        competitor: string;
        title: string;
        description: string;
        tags: string[];
        viewCount: number;
        relativeScore: number;
      }> = [];

      for (const url of urls) {
        const { channel, videos } = await getRecentChannelVideos(url, limit);
        const { enriched } = buildCompetitiveSummary(videos);

        for (const video of enriched) {
          allVideos.push({
            competitor: channel.title,
            title: video.title,
            description: video.description,
            tags: video.tags,
            viewCount: video.viewCount,
            relativeScore: video.relativeScore
          });
        }
      }

      const winners = allVideos
        .filter((v) => v.relativeScore >= 1.2)
        .sort((a, b) => b.relativeScore - a.relativeScore)
        .slice(0, Math.max(ideasCount * 2, 10));

      const tagFrequency = winners
        .flatMap((v) => v.tags)
        .reduce<Record<string, number>>((acc, tag) => {
          const key = normalizeTag(tag);
          if (!key) return acc;
          acc[key] = (acc[key] ?? 0) + 1;
          return acc;
        }, {});

      const topTags = Object.entries(tagFrequency)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 30)
        .map(([tag]) => tag);

      const ideas = winners.slice(0, ideasCount).map((video, index) => {
        const topic = pickTopicForVideo(video);

        const specificTags = [
          `colapinto ${topic}`,
          `colapinto vs ${topic}`,
          `${topic} f1`
        ];

        const combined = [
          ...new Set([
            ...specificTags,
            ...BASE_F1_ARGENTA_TAGS,
            ...topTags.slice(0, 10)
          ])
        ];

        const trimmed = combined.filter(Boolean).slice(0, 25);

        return {
          rank: index + 1,
          fromCompetitor: video.competitor,
          sourceTitle: video.title,
          topic,
          tags: trimmed
        };
      });

      return jsonContent({ ideasCount: ideas.length, ideas });
    });
  }
);

server.registerTool(
  "generate_full_video_brief_for_f1_argenta",
  {
    description:
      "Generate complete editorial video briefs for F1 Argenta. Each brief includes a detected topic, a matched antagonist, a suggested title, opening hook lines, content development bullets, a closing CTA, and a full suggested tag set. Use this to produce ready-to-shoot video ideas from competitor data.",
    inputSchema: {
      urls: z.array(z.string().url()).min(1).max(5).describe("Competitor YouTube channel URLs to scan."),
      limit: z.number().int().min(5).max(30).default(20).describe("Number of recent videos to inspect per channel, between 5 and 30."),
      briefsCount: z.number().int().min(1).max(8).default(3).describe("Number of full video briefs to generate, between 1 and 8.")
    }
  },
  async ({ urls, limit, briefsCount }) => {
    return safeTool(async () => {
      const winners = await buildWinnerPool(urls, limit);

      const briefs = winners.slice(0, briefsCount).map((video, index) => {
        const topic = pickTopicForVideo(video);
        const antagonists = pickAntagonistsForTopic(topic);
        const antagonist = antagonists[index % antagonists.length] ?? "LAWSON";

        const titleOptions = [
          `COLAPINTO DESTROZA A ${antagonist} Y ENCIENDE A TODO EL PADDOCK`,
          `¡¡ESTALLA LA F1!! ${antagonist} QUEDA EN EL CENTRO DEL ESCÁNDALO Y COLAPINTO APROVECHA`,
          `ÚLTIMA HORA: COLAPINTO CAMBIA EL TABLERO Y ${antagonist} QUEDA MUY TOCADO`
        ];

        const suggestedTitle = titleOptions[index % titleOptions.length];

        const tags = [
          "franco colapinto",
          "colapinto",
          `colapinto ${topic}`,
          `colapinto vs ${antagonist.toLowerCase()}`,
          "f1 argentina",
          "f1 en español",
          `${topic} f1`,
          "formula 1"
        ];

        return {
          rank: index + 1,
          topic,
          antagonist,
          sourceCompetitor: video.competitor,
          sourceTitle: video.title,
          sourceRelativeScore: video.relativeScore,
          suggestedTitle,
          openingHook: [
            `Lo de ${antagonist} ya no se puede esconder más y Colapinto quedó en el medio de una historia que está sacudiendo al paddock.`,
            `En las últimas horas pasó algo que cambia por completo la lectura de este conflicto y deja a Colapinto mejor parado de lo que muchos imaginaban.`
          ],
          developmentBullets: [
            "Explicar qué pasó exactamente y por qué el tema explotó ahora.",
            "Conectar el conflicto con Colapinto y el rival o equipo involucrado.",
            "Sumar contexto reciente: GP, paddock, mercado, declaraciones o señales del entorno.",
            "Marcar el giro narrativo: quién parecía ganador y quién terminó golpeado.",
            "Cerrar con qué puede pasar en el próximo GP o en los próximos días."
          ],
          closingCTA:
            "Cerrá pidiendo opinión sobre si Colapinto sale beneficiado, perjudicado o si esto recién empieza; después pedí suscripción y campanita de forma natural.",
          suggestedTags: tags
        };
      });

      return jsonContent({ briefs });
    });
  }
);

server.registerTool(
  "daily_f1_argenta_brief",
  {
    description:
      "Generate a daily competitive editorial brief for F1 Argenta by analyzing recent videos from one or more competitor channels. Returns dominant topics, strongest competitors by topic, and ranked content ideas for publication today.",
    inputSchema: {
      urls: z
        .array(z.string().url())
        .min(1)
        .max(5)
        .describe("List of competitor YouTube channel URLs to analyze."),
      limit: z
        .number()
        .int()
        .min(5)
        .max(30)
        .default(20)
        .describe("How many recent videos to inspect per channel, between 5 and 30."),
      ideasCount: z
        .number()
        .int()
        .min(3)
        .max(10)
        .default(5)
        .describe("How many recommended editorial ideas to return, between 3 and 10.")
    }
  },
  async ({ urls, limit, ideasCount }) => {
    return safeTool(async () => {
      const allVideos: Array<{
        competitor: string;
        title: string;
        description: string;
        tags: string[];
        viewCount: number;
        likeCount: number;
        commentCount: number;
        publishedAt: string;
        relativeScore: number;
        titlePatterns: ReturnType<typeof analyzeTitlePatterns>;
      }> = [];

      const topicCoverage: Record<
        string,
        Array<{ competitor: string; avgRelativeScore: number; count: number }>
      > = {};

      for (const url of urls) {
        const { channel, videos } = await getRecentChannelVideos(url, limit);
        const { enriched } = buildCompetitiveSummary(videos);

        for (const video of enriched) {
          allVideos.push({
            competitor: channel.title,
            title: video.title,
            description: video.description,
            tags: video.tags,
            viewCount: video.viewCount,
            likeCount: video.likeCount,
            commentCount: video.commentCount,
            publishedAt: video.publishedAt,
            relativeScore: video.relativeScore,
            titlePatterns: video.titlePatterns
          });
        }

        for (const topic of COMPETITOR_PRIORITY_TOPICS) {
          const matches = enriched.filter((video) =>
            topicMatches(video.title, video.description, video.tags, topic)
          );

          if (!matches.length) continue;

          topicCoverage[topic] ??= [];
          topicCoverage[topic].push({
            competitor: channel.title,
            avgRelativeScore: Number(
              average(matches.map((m) => m.relativeScore)).toFixed(2)
            ),
            count: matches.length
          });
        }
      }

      const opportunities = Object.entries(topicCoverage)
        .map(([topic, competitors]) => ({
          topic,
          competitors,
          strongestCompetitor: [...competitors].sort(
            (a, b) => b.avgRelativeScore - a.avgRelativeScore
          )[0]
        }))
        .sort(
          (a, b) =>
            b.strongestCompetitor.avgRelativeScore -
            a.strongestCompetitor.avgRelativeScore
        );

      const winners = allVideos
        .filter((v) => v.relativeScore >= 1.2)
        .sort((a, b) => b.relativeScore - a.relativeScore)
        .slice(0, Math.max(ideasCount * 2, 10));

      const topicScores = COMPETITOR_PRIORITY_TOPICS.map((topic) => {
        const matches = winners.filter((video) =>
          topicMatches(video.title, video.description, video.tags, topic)
        );

        return {
          topic,
          count: matches.length,
          avgRelativeScore: Number(
            average(matches.map((m) => m.relativeScore)).toFixed(2)
          ),
          examples: matches.slice(0, 2).map((m) => m.title)
        };
      })
        .filter((t) => t.count > 0)
        .sort((a, b) => b.avgRelativeScore - a.avgRelativeScore || b.count - a.count);

      const recommendedIdeas = topicScores.slice(0, ideasCount).map((topic, index) => ({
        rank: index + 1,
        topic: topic.topic,
        whyNow: `Tema detectado en videos de competidores con rendimiento relativo alto (${topic.avgRelativeScore}x sobre mediana reciente).`,
        competitorExamples: topic.examples,
        suggestedTitleFormula:
          topic.topic === "colapinto"
            ? "COLAPINTO + VERBO BRUTAL + ANTAGONISTA + CONSECUENCIA"
            : "ÚLTIMA HORA / FILTRACIÓN + REVELACIÓN + REACCIÓN",
        suggestedAngleForF1Argenta:
          `Llevar el tema "${topic.topic}" al universo Colapinto/F1 Argenta con tono rioplatense, conflicto claro y consecuencia fuerte.`,
        suggestedTags: [
          "franco colapinto",
          `colapinto ${topic.topic}`,
          "f1 argentina",
          "f1 en español",
          topic.topic
        ]
      }));

      return jsonContent({
        competitorsAnalyzed: urls,
        opportunities,
        recommendedIdeas,
        notes:
          "Usar recommendedIdeas como base para títulos, tags y guiones del día. Opportunities muestra qué temas domina cada competidor y dónde conviene competir o copiar formato."
      });
    });
  }
);

  return server;
}