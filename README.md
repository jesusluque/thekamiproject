# thekamiproject

Private home of Kami: executable USD twins that come alive in the browser and in Unreal.

| Folder | What it is | Came from |
|---|---|---|
| `kami/` | Web app: three.js viewer of USD twins, each running its own logic and exposed as an MCP server, with MuJoCo physics in the browser | `kami-web` repo (history kept) |
| `kamiUE5/` | Unreal Engine 5 side of Kami | `kamiUE5` repo (history kept) |
| `deploy/kami/` | Cloudflare Worker + build/upload scripts for kami.lucab.co.uk | sysop deploy folder |
| `deploy/kamiusd/` | Cloudflare Worker + upload scripts for kamiusd.lucab.co.uk (USD Diner viewer) | sysop deploy folder |

Heavy data (twin packages, renders, captures, `node_modules`, build output) is not in git: packages live in the private
R2 buckets `kami-assets` and `kamiusd-assets`.

The agent framework (darksoul) is a separate repo and is not part of this one.
