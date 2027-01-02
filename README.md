<div align="center">

<img src="./client/public/favicon.svg" width="54" alt="Chatio Logo" />

# Chatio

**Encrypted before it leaves your screen. Unreadable everywhere else.**  
Chatio is a real-time, **End-to-End Encrypted (E2EE)** group messenger powered by the **Signal Protocol** (`X3DH` + `Double Ratchet` + `Sender Keys`) and a zero-knowledge relay server.  
Even under complete database compromise, only authenticated ciphertext is ever exposed—never your keys or conversations.

<p>
  <img src="https://img.shields.io/badge/Signal%20Protocol-X3DH%20%C2%B7%20Double%20Ratchet%20%C2%B7%20Sender%20Keys-7C3AED?style=for-the-badge" alt="Signal Protocol" />
  <img src="https://img.shields.io/badge/Cipher-XChaCha20--Poly1305-4F46E5?style=for-the-badge" alt="XChaCha20-Poly1305" />
  <img src="https://img.shields.io/badge/Server-Zero--Knowledge-10B981?style=for-the-badge" alt="Zero-Knowledge Server" />
  <img src="https://img.shields.io/badge/Deploy-Docker%20Compose-0EA5E9?style=for-the-badge" alt="Docker Compose" />
</p>

  <p align="center">
    <img src="./docs/chat-preview.jpg" width="78%" alt="Chatio Encrypted Group Workspace" />
    <br />
    <sub><em>Real-time encrypted rooms on a layered dark workspace — plaintext never leaves the browser.</em></sub>
  </p>

</div>

---

## Why You Can Trust Chatio

<table>
  <tr>
    <td width="54%" valign="top">
      <p>Most messaging platforms ask you to trust a privacy policy. Chatio removes the server from the trust equation entirely:</p>
      <ul>
        <li><strong>Device-Only Key Vault (<code>IndexedDB</code>):</strong> Identity keys, pre-keys, session ratchets, and local chat history live strictly inside your browser (<code>chatio-e2ee-db</code>).</li>
        <li><strong>Encrypted Before Transmission:</strong> Every message is locked and signed client-side using <strong>XChaCha20-Poly1305</strong> and <strong>Ed25519 / X25519</strong> before hitting the network.</li>
        <li><strong>Powered by the Signal Protocol:</strong> Combines <strong>X3DH</strong> + <strong>Double Ratchet</strong> + <strong>Sender Keys</strong> so rooms scale cleanly without exposing keys.</li>
        <li><strong>Zero-Knowledge Relay:</strong> Express, Socket.IO, and PostgreSQL store only public bundles, encrypted key boxes, and ciphertexts.</li>
      </ul>
    </td>
    <td width="46%" valign="middle" align="center">
      <img src="./docs/auth-preview.jpg" width="95%" alt="Chatio Auth Screen" />
      <br />
      <sub><em>Zero-tracking authentication &amp; invite-only onboarding.</em></sub>
    </td>
  </tr>
</table>

---

## Cryptographic Engine: The Signal Protocol

Chatio implements the same **Signal Protocol** design used by modern private messengers—split cleanly across three stages inside your browser:

| Stage | Technique | Purpose | Code |
| :---: | :--- | :--- | :--- |
| **1** | **X3DH** *(Extended Triple Diffie-Hellman)* | Establishes a shared secret asynchronously using Ed25519→X25519 Identity Keys, Signed Pre-Keys, and One-Time Pre-Keys. | [`x3dh.ts`](./client/src/crypto/x3dh.ts) |
| **2** | **Double Ratchet** | Provides forward secrecy & break-in recovery for pairwise `1:1` channels that deliver group keys. | [`ratchet.ts`](./client/src/crypto/ratchet.ts) |
| **3** | **Sender Keys** *(WhatsApp-style `1:N`)* | Distributes one `SenderKey` per member via X3DH, then signs & encrypts each group message once with **XChaCha20-Poly1305**. | [`senderkey.ts`](./client/src/crypto/senderkey.ts) |

---

## System Architecture

<p align="center">
  <img src="./docs/architecture.jpg" width="82%" alt="Chatio End-to-End Encrypted System Architecture" />
  <br />
  <sub><em>End-to-end encrypted data flow &amp; zero-knowledge boundary — editable source in <a href="./docs/chatio-architecture.excalidraw"><code>docs/chatio-architecture.excalidraw</code></a>.</em></sub>
</p>

---

## What's Inside the Box

- **Invite-Only Rooms (`/join/:code`):** Spin up a room, copy the invite link, or paste any invite link/code straight into the sidebar.
- **Host Safety Gate (Real-Time Bouncer):** Leaked invite link? No problem. Guests wait in a lobby while the room host gets an instant **Allow / Deny** popup, and the guest sees **Permission Accepted** or **Permission Denied** in real time. Zero keys or messages are shared until the host clicks **Allow**.
- **Survives Browser Refresh:** Decrypted chat history and your active room persist locally in **IndexedDB** + `localStorage`, plus automatic catch-up sync (`/api/groups/:groupId/sync`) grabs anything you missed while offline.
- **JWT + Bcrypt Auth:** Protects both REST endpoints and Socket.IO WebSocket handshakes.
- **Layered Dark UI:** React 19 + Tailwind CSS v4 with a custom keyhole-bubble brand identity and zero developer-terminal clutter.

---

## Tech Stack

| Layer | Built With |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router 7, Socket.IO Client |
| **Browser Crypto** | `@noble/curves` (Ed25519 / X25519), `@noble/hashes` (HKDF / SHA-256), `@noble/ciphers` (XChaCha20-Poly1305), `idb` |
| **Backend** | Node.js 22, Express 5, TypeScript (`tsx`), Socket.IO 4, `bcryptjs`, `jsonwebtoken` |
| **Database** | PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`, `pg`) |
| **Containers** | Docker Compose, `nginx:alpine` (reverse proxy + SPA routing), `node:22-alpine`, `postgres:16-alpine` |

---

## Run It on Your PC (Docker — 3 Steps)

### Prerequisites
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (with `docker compose`)
- Ports `3000` (app) and `5002` (API) free on your machine

### 1. Clone the repo
```bash
git clone https://github.com/RudrakshShrimali-iitr/chatio.git
cd chatio
```

### 2. Create `server/.env`
`docker-compose.yml` wires up Postgres automatically, and reads `./server/.env` on startup:

```env
DATABASE_URL="postgresql://postgres:postgres@db:5432/chatio"
JWT_SECRET="replace-with-a-long-random-secret"
```

*(Change `JWT_SECRET` in both `server/.env` and `docker-compose.yml` before deploying publicly.)*

### 3. Build & boot the whole stack
```bash
docker compose up --build
```
*(Run in background with `docker compose up --build -d`.)*

Docker Compose automatically boots **PostgreSQL 16**, applies Prisma migrations (`npx prisma migrate deploy --config prisma7.config.ts`), starts the **Express + Socket.IO** relay, builds the **React** client, and serves everything via **Nginx** at:

> **http://localhost:3000**

---

## Try the E2EE + Host Approval Flow Yourself

> [!TIP]
> Open one normal browser tab and one Incognito window to watch the real-time **Host Approval** gate and local `IndexedDB` encryption work side by side.

1. Open **http://localhost:3000**, create **Account A**, make a room, and click **Copy Invite Link**.
2. Open an **Incognito window** at **http://localhost:3000**, create **Account B**, and visit the invite link (or paste it into **Join**).
3. **Account A** gets a live permission modal → click **Allow**.
4. **Account B** pops in immediately and chats end-to-end encrypted — refresh either tab and your messages stay right where they belong.

---

## Embedding Chatio Inside Another Dockerized App

- **Behind your own proxy (Nginx / Traefik / Caddy):** Attach your proxy to the `chatio_default` Docker network, route a subdomain (e.g. `chat.yourdomain.com`) to `http://client:80`, and set `CLIENT_URL` + `VITE_API_URL` to that domain.
- **API / Socket integration:** Connect from your own services to `http://server:5001` inside Docker (or `http://localhost:5002` on host) and update `CLIENT_URL` for CORS.

---

## Useful Docker Commands

| What you want | Command |
| :--- | :--- |
| Rebuild after editing code | `docker compose up --build` |
| Stream server & client logs | `docker compose logs -f server client` |
| Stop containers (keep DB data) | `docker compose down` |
| Wipe everything including Postgres volume | `docker compose down -v` |
