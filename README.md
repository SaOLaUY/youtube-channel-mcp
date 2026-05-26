# youtube-channel-mcp

MCP server to analyze YouTube channels and generate editorial ideas/briefs for F1 content workflows.

## Requirements

- Node.js 20+
- A YouTube Data API key

## Setup

```bash
npm install
```

Create a `.env` file in the project root:

```env
YOUTUBE_API_KEY=your_key_here
PORT=3000
```

## Development

Local stdio mode:

```bash
npm run dev:stdio
```

Remote mode:

```bash
npm run dev:remote
```

## Notes

- Do not commit your `.env`
- Bring your own YouTube API key