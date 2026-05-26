# youtube-channel-mcp

MCP server built with the [Model Context Protocol TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) to analyze YouTube channels via the YouTube Data API v3.

Built for **F1 and Franco Colapinto content**, but the core tools are generic and can be adapted to any niche by swapping the topic lists, antagonist map, and base tag set in `server.ts`.

***

## What it does

This server exposes a set of tools that an AI assistant (like Perplexity) can call to retrieve and analyze YouTube channel data. It was designed to support a faceless F1 YouTube channel workflow: monitor competitors, spot breakout content, and generate editorial briefs with title formulas, tags, and content angles — all focused on Franco Colapinto and the F1 universe.

***

## Tools

| Tool | Description |
|------|-------------|
| `resolve_channel_url` | Normalize a YouTube channel URL and return metadata: ID, title, description, subscribers, views, thumbnails. |
| `get_channel_recent_videos` | Fetch recent uploads with titles, dates, video URLs, thumbnails, and descriptions. |
| `get_channel_overview` | High-level first look at any channel: metadata + recent videos with links and thumbnails. |
| `get_channel_video_stats` | Recent videos enriched with view count, likes, comments, tags, engagement rate, category, and duration. |
| `find_breakout_videos` | Identify videos that performed 1.5x or more above the channel's recent median view count. |
| `extract_title_formulas` | Extract title structure patterns (Colapinto mentions, violent verbs, antagonists, double-story, all-caps) per video. |
| `get_upload_timing_pattern` | Analyze when a competitor publishes: grouped by UTC hour and weekday. |
| `get_competitor_topic_heatmap` | Measure which priority topics appear most and how strongly they perform in a channel. |
| `get_competitor_gap_opportunities` | Compare 2–5 channels and find which competitor dominates each topic, with relative score. |
| `competitive_channel_brief_for_f1_argenta` | Full competitive brief from a single channel: top videos, repeated tags, title pattern stats, editorial recommendations. |
| `compare_competitors_for_f1_argenta` | Compare 2–5 channels: median views, engagement rate, title pattern counts, top 3 performers per channel. |
| `recommend_video_ideas_for_f1_argenta` | Ranked editorial ideas based on strong competitor topics with suggested title formulas, angles, and tags. |
| `generate_titles_for_f1_argenta_from_competitors` | Generate conflict-driven, Colapinto-first title templates from high-performing competitor videos. |
| `generate_tags_for_f1_argenta_from_competitors` | Combine base channel tags with top competitor tags and priority topics into ready-to-paste tag sets. |
| `generate_full_video_brief_for_f1_argenta` | Full editorial briefs: topic, antagonist, suggested title, opening hook, content bullets, CTA, and tags. |
| `daily_f1_argenta_brief` | Daily competitive brief: dominant topics, strongest competitors per topic, and ranked content ideas for today. |

***

## Supported URL formats

All tools accept standard YouTube channel URLs:

```
https://www.youtube.com/@handle
https://www.youtube.com/channel/UC...
https://www.youtube.com/user/username
```

***

## Requirements

- Node.js 20+
- A YouTube Data API v3 key ([get one here](https://console.cloud.google.com/apis/library/youtube.googleapis.com))

***

## Setup

```bash
git clone https://github.com/SaOLaUY/youtube-channel-mcp.git
cd youtube-channel-mcp
npm install
```

Create a `.env` file in the project root:

```env
YOUTUBE_API_KEY=your_youtube_data_api_v3_key_here
PORT=3000
```

> ⚠️ Never commit your `.env`. It is already in `.gitignore`.

***

## Running locally

**stdio mode** (for local AI client integration):

```bash
npm run dev:stdio
```

**Remote Streamable HTTP mode** (for Perplexity or any remote MCP client):

```bash
npm run dev:remote
```

Build and run compiled output:

```bash
npm run build
npm run start:remote
```

***

## Connecting to Perplexity

Deploy to a platform that provides HTTPS (Railway, Render, etc.) and use the `/mcp` endpoint as your MCP Server URL.

In Perplexity → Account settings → Connectors → + Custom connector → Remote:

| Field | Value |
|-------|-------|
| Name | `youtube-channel-mcp` |
| MCP Server URL | `https://your-deployed-url.com/mcp` |
| Authentication | None |
| Transport | Streamable HTTP |

***

## Deploy

The repo includes a `Dockerfile` ready to use. Any platform that supports Docker or Node.js will work (Railway, Render, Fly.io, etc.).

Set the `YOUTUBE_API_KEY` environment variable in your platform's settings — **do not upload your `.env` file**.

Build command:

```bash
npm install && npm run build
```

Start command:

```bash
npm run start:remote
```

***

## Adapting to other niches

The F1/Colapinto-specific logic lives in a few constants and functions inside `server.ts`:

- `VIOLENT_VERBS` — dramatic action words for title pattern detection
- `ANTAGONISTS` — rival names for conflict analysis
- `COMPETITOR_PRIORITY_TOPICS` — topic list used across heatmap, gap, and brief tools
- `BASE_F1_ARGENTA_TAGS` — base tag set combined in tag generation tools
- `pickAntagonistsForTopic()` — maps topics to relevant rivals
- `analyzeTitlePatterns()` — detects niche-specific patterns in titles

Replace these with your own niche's terms and the rest of the tools work as-is.

***

## Tech stack

- [TypeScript](https://www.typescriptlang.org/)
- [Model Context Protocol SDK](https://github.com/modelcontextprotocol/typescript-sdk) (`@modelcontextprotocol/sdk`)
- [Zod](https://zod.dev/) for input validation
- [Express](https://expressjs.com/) for remote Streamable HTTP transport
- [YouTube Data API v3](https://developers.google.com/youtube/v3)

***

## License

MIT — see [LICENSE](./LICENSE).
