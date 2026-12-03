# Task Bounties

A small DApp for paying people to do small jobs. Someone posts a task (fix a bug, design a poster, write notes) and locks an ETH reward in the contract. Anyone can submit their work before the deadline. The poster approves it and the contract pays the worker, or rejects it and the task opens up again. If nobody does the task, the poster cancels it and gets the reward back. Because the reward sits in the contract, the worker doesn't have to trust that the poster will pay. Students and clubs on campus could use it for small paid help.

This is idea #8 from the assignment, with the stretch feature (deadlines and refunds) and a leaderboard on top.

## Team
| Name | Roll no | Main part (contract / backend / frontend) |
|---|---|---|
| Aatqa Rehman | 23I-0012 | contract + tests, deployment |
| Moomena Asad | 23I-0054 | backend (indexer, API) |
| Maha Asghar | 23I-0010 | frontend (pages, transactions) |

## Architecture

```mermaid
flowchart LR
    FE["React (Vite)"] -- "HTTP reads" --> BE["Express API"]
    BE <--> DB[("PostgreSQL (Neon)")]
    FE -- "MetaMask signs writes" --> SC["TaskBounties on Sepolia"]
    SC -- "events: reconciler (eth_getLogs)" --> BE
```

The contract emits an event for every state change. The backend decodes those events (`backend/src/indexer/decode.ts`) and projects them into its own tables (`project()` in `backend/src/indexer/ingest.ts`). React reads everything from the API and only talks to the chain to send transactions through MetaMask.

**Indexing note.** The live deployment runs on the reconciler only. I tried ngrok, Cloudflare Tunnel and localtunnel to expose the webhook endpoint, but all three were blocked or timed out on my network (PTCL), so Alchemy could not reach my laptop. The backend polls `eth_getLogs` every 15 s and treats events as final after 6 confirmations, so a transaction shows up in the app about 1.5 minutes after it is mined. The webhook receiver (`backend/src/webhooks/alchemy.ts`) is still in the code and is covered by the backend tests (signed delivery, forged signature rejected, duplicate delivery ignored).

## Smart contract

`contracts/contracts/TaskBounties.sol`

- Sepolia address: `0x98199C9c78fD128927a8a734241FAC7ae7c5387f`
- Etherscan: https://sepolia.etherscan.io/address/0x98199C9c78fD128927a8a734241FAC7ae7c5387f
- Deploy block: 12262063

| Function | Who can call it | Event |
|---|---|---|
| `postTask(title, description, deadline)` payable | anyone; the ETH sent is the reward | `TaskPosted(taskId, poster, title, description, reward, deadline)` |
| `submitWork(taskId, proof)` | anyone except the poster, while the task is open and before the deadline | `WorkSubmitted(taskId, worker, proof)` |
| `approveWork(taskId)` | the poster, when work is waiting for review; pays the worker | `TaskCompleted(taskId, worker, reward)` |
| `rejectWork(taskId)` | the poster; the task becomes open again | `WorkRejected(taskId, worker)` |
| `cancelTask(taskId)` | the poster, while the task is open; refunds the reward | `TaskCancelled(taskId, poster, refund)` |

Custom errors: `InvalidTitle`, `InvalidDescription`, `InvalidProof`, `ZeroReward`, `InvalidDeadline`, `TaskNotFound`, `NotPoster`, `WrongStatus`, `DeadlinePassed`, `PosterCannotSubmit`, `TransferFailed`.

Design decisions:
- Only one submission can be under review at a time. That keeps the state machine small: Open, then Submitted, then Completed (or back to Open on reject).
- The poster can't cancel while work is waiting for review. Otherwise they could look at the work, cancel, and keep both the work and the money.
- `approveWork` and `cancelTask` set the status and zero the reward before sending ETH (Checks, Effects, Interactions), so a malicious receiver can't re-enter and get paid twice.

Tests: 16 in `contracts/test/TaskBounties.ts`, 11 of them revert cases. Backend: 14 tests. Frontend: 4 tests.

## API
| Method & path | Returns |
|---|---|
| `GET /api/tasks?status=open\|submitted\|completed\|expired\|cancelled&poster=0x..&q=text&page&pageSize` | Paginated task list with derived status |
| `GET /api/tasks/:id` | Task details, every submission (pending, approved or rejected), payout or cancellation |
| `GET /api/accounts/:address` | Tasks I posted, work I submitted, total ETH earned |
| `GET /api/leaderboard?limit=10` | Top workers by ETH earned and top posters by ETH paid |
| `GET /api/stats` | Counts, total ETH paid, indexer sync status |
| `GET /health`, `GET /ready` | Liveness and readiness |
| `POST /webhooks/alchemy` | Alchemy webhook receiver (signature checked) |

Status is derived from events. A task is cancelled if there is a `TaskCancelled`, completed if there is a `TaskCompleted`, submitted if a submission has no rejection, expired if it is still open after the deadline, and open otherwise. Wei amounts are stored and returned as strings so nothing gets rounded.

## Run it locally
Needs Node 22+, a Postgres database (I used a free Neon database; Docker works too) and MetaMask. All commands run from this folder.

1. `npm install`
2. Terminal 1: `npm run chain` (local blockchain, leave it running)
3. Terminal 2:
   ```bash
   npm run deploy:local
   npm run export:local
   cp backend/.env.example backend/.env
   ```
   In `backend/.env` set `DATABASE_URL` to your Postgres URL, `RPC_URL="http://127.0.0.1:8545"`, `CONFIRMATIONS=0` and `LOG_CHUNK_BLOCKS=1000`.
4. `npm run db:deploy -w backend`, then `npm run backend` (http://localhost:4000)
5. Terminal 3: `npm run frontend` (http://localhost:5173)
6. In MetaMask, import two of the test accounts printed by `npm run chain`. Post a task with one and submit work with the other.

Tests: `npm run test`. The backend tests need a Postgres database; with Neon, set `TEST_DATABASE_URL` to a separate test database first.

### On Sepolia
```bash
cd contracts
npx hardhat keystore set SEPOLIA_RPC_URL
npx hardhat keystore set SEPOLIA_PRIVATE_KEY
cd ..
npm run deploy:sepolia
npm run export
```
Then in `backend/.env` use the Alchemy Sepolia URL for `RPC_URL`, with `CONFIRMATIONS=6` and `LOG_CHUNK_BLOCKS=10`. Run `npm run db:reset -w backend`, then `npm run backend` and `npm run frontend`.

## Screenshots

Local chain, full flow:

| Task posted | Work submitted |
|---|---|
| ![](docs/screenshots/01-local-task-posted-dashboard.png) | ![](docs/screenshots/03-local-submission-pending.png) |

| Approve confirmed | Task completed |
|---|---|
| ![](docs/screenshots/04-local-approve-confirmed.png) | ![](docs/screenshots/05-local-task-completed.png) |

Sepolia:

| Post task on Etherscan | Task listed from the backend |
|---|---|
| ![](docs/screenshots/06-sepolia-post-task-etherscan.png) | ![](docs/screenshots/07-sepolia-task-list.png) |

| Work submitted (pending) | Approve confirmed on-chain |
|---|---|
| ![](docs/screenshots/08-sepolia-work-submitted.png) | ![](docs/screenshots/09-sepolia-approve-confirmed.png) |

| Task completed, worker paid | Leaderboard |
|---|---|
| ![](docs/screenshots/10-sepolia-task-completed.png) | ![](docs/screenshots/11-sepolia-leaderboard.png) |

## Demo video
<link>

## What I learned / what was hard
- The backend only knows what events tell it. To show "rejected" on a submission I needed a `WorkRejected` event that names the worker, and a way to find the right submission row (the worker's latest one that has no rejection yet).
- Reorgs: every table row points at the event that created it. When an event is removed, `onDelete: Cascade` removes the rows it created, and `SetNull` clears rejections and cancellations, so the status rolls back by itself.
- Showing the right buttons to the right person (poster or worker) at the right status took more thought than the contract did.
- Practical problems: the hosted database adds latency, so the backend tests needed a longer timeout; Ignition refuses to deploy while an earlier transaction from the same wallet is unconfirmed; and every tunnel service was blocked on my network, which is why indexing runs on the reconciler alone.
