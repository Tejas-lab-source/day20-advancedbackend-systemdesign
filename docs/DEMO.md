# Recording plan

The video is about 1.5 minutes. The words are in [SPEECH.md](SPEECH.md).

## Before recording

1. Close heavy programs. Start Docker Desktop.
2. Start the project and wait until the log shows `[DASHBOARD] ... ready`:

   ```bash
   docker compose up --build
   ```

3. Open http://localhost:8080 in a full-screen window at 1920×1080. Press F11 to hide the browser bars. Everything should fit without scrolling. If not, set the browser zoom to 90%.
4. Choose Light or Dark with the button at the top right.
5. Set users to **medium** and the algorithm to **Round robin**. Set "Send to v2" to 10% and "v2 bug" to None.
6. Practise the clicks once: Kill app-2, Start app-2, Stop origin, Start origin.
7. Press **Start load**. Wait 60 seconds, so the chart is full and every edge has its copies.
8. Press **Reset counts**, wait 12 seconds, then start recording. The reset also clears the chart, and the numbers need 10 seconds to fill.

Do not press **Purge** before you stop the origin. The files would really fail.

## The plan

| Time | Click or show | Line of the speech |
|---|---|---|
| 0:00 | The whole dashboard with traffic running | "What happens when one of your servers dies..." |
| 0:11 | Move the mouse over panel 1 (CDN) | "Small shops near you keep popular pizzas ready. That is a CDN." |
| 0:18 | Move to panel 2 (load balancer) | "...one person sends each customer to a free counter." |
| 0:25 | Move to panel 3 (service mesh) | "...a helper stands next to each cook..." |
| 0:37 | Point at the "Requests per second" number | "My project runs all three on my laptop..." |
| 0:42 | **Click Kill on app-2** | "Now I kill one app server." |
| 0:46 | Point at app-2. It changes to "✖ Removed" | "Then the health checks fail, and it is out." |
| 0:52 | Point at the chart: the orange band ends, the top edge stays level | "The total traffic stays the same." |
| 0:55 | Point at the table "Since app-2 was killed", column Failed | "A few requests can fail here... I show that number." |
| 1:02 | **Click Stop origin** | "Next, I stop the origin..." |
| 1:07 | Point at the bar while it turns from HIT to STALE | "The edge servers keep sending their saved copies." |
| 1:14 | Point at "Files (CDN)" in the table | "...but users still get them." |
| 1:17 | Stay on the dashboard. The bar is now almost all STALE | "At a bigger scale, the ideas stay the same..." |
| 1:27 | Show the whole dashboard, no clicks | "What I learned: failure is normal..." |

The times are an estimate from the word count. Read the speech aloud once with a clock and adjust.

After recording, press **Start origin** and **Start** on app-2.

### If you want 15 more seconds

Pick one:

- Click **Call pricing without a certificate** and show that both answers are REFUSED.
- Click **50%** at "Send to v2" and show the canary bar move.
- Click **Make app-3 slow**, then **Least requests**, and show app-3 get less traffic.

## If something goes wrong

| Problem | What to do |
|---|---|
| The page does not open | Run `docker compose ps`. Wait until all are "healthy". |
| "port is already allocated" | Copy `.env.example` to `.env`, change the port, start again. |
| "Pool overlaps with other one on this address space" | Another Docker network uses the same addresses. Run `docker network ls` and remove an old one you do not need. |
| Kill or Stop shows an error | The dashboard cannot reach Docker. On Linux check `/var/run/docker.sock`. The terminal way: `docker kill day20-app-2` and `docker stop day20-origin`. |
| Failed is 0 after the kill | That is normal and correct. Say "this time it was zero". |
| Failed is 1 to 4 | Also normal. Those requests were running on app-2. |
| Many file requests fail | The edges had no copies. Start the origin, wait 60 seconds, try again. |
| The bar still shows HIT after Stop origin | Wait. The copies are fresh for 10 seconds, and the bar shows the last 10 seconds. |
| The canary shows 7% or 13% | Normal. The choice is random and the window is short. |
| Anything else is strange | Run the two commands below. It takes about a minute. |

```bash
docker compose down -v
```

```bash
docker compose up --build
```
