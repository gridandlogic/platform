# Grid & Logic MCP

The local server gives Codex and Claude Code read access to companies, pages and workspace posts. Supabase checks the signed-in account's permissions for each request. The server only accepts the project's publishable key and a user access token. It does not require a database password or service key.

1. Install dependencies in the project folder with `npm.cmd install`.
2. Set `GRIDLOGIC_ACCESS_TOKEN` in the environment used to launch your tool. Use a current user session access token issued by this project's Supabase Auth. Keep it out of chat, Git and shared config. When it expires, replace it and restart the tool.
3. Start Claude Code from the project folder and approve the project's `.mcp.json` entry when prompted. In Codex CLI, run the command below from the project folder. For other Codex surfaces, use the same executable and arguments in MCP settings and forward the same environment variable.

```powershell
codex mcp add grid-logic -- node "$((Get-Location).Path)\mcp\server.mjs"
```

The tools are `list_companies`, `list_company_pages` and `list_company_posts`.

[Coding with MCP in Codex](https://learn.chatgpt.com/docs/extend/mcp) · [MCP in Claude Code](https://code.claude.com/docs/en/mcp)
