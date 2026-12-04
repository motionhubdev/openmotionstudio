# 34. A remote MCP server is signed in to in the person's browser

> **Status:** Accepted · **Date:** 2026-12-04

How the Studio signs in to a remote MCP server that takes no key, only an account (Replicate, Runway, Notion), and
where that sign-in is kept.

## Context

Many remote MCP servers take no key a person could paste. They follow the MCP specification's authorization: OAuth
2.1 with PKCE, the server's authorization server found from its protected-resource metadata, and the client registered
dynamically. Under [ADR 0032](0032-the-studio-is-the-only-client-of-the-persons-mcp-servers.md), the Studio is the only
client of the person's servers, so it must sign in itself, once, for every agent. Handing each agent the server to sign
in to on its own was turned down there.

The Studio has no web address of its own and no client registered ahead of time with any vendor.

## Decision

- **The Studio signs in through the person's own browser**, never in a window of its own: the authorization page opens
  with `shell.openExternal` (https, or http only on this machine), and the browser comes back to
  `http://127.0.0.1:<port>/callback`. That address listens only while a sign-in waits (5 minutes at most), answers only
  the request carrying this sign-in's random `state`, and closes once it is heard. One sign-in waits at a time.
- **It registers itself dynamically as a public client** (`OpenMotionStudio`, no secret, the loopback redirect, the
  authorization-code and refresh-token grants), with PKCE (S256) and the resource indicator. The client package
  (`@modelcontextprotocol/client`) runs the protocol: discovery, registration, the code's exchange, and a refresh when
  the server refuses a token. The Studio's own code (`main/mcp-oauth.ts`) keeps what it saves and answers the browser.
  The loopback port of the last sign-in is used again when it is free, so the client registered then is used again.
- **The sign-in is sealed as a key is**: the client's registration, the tokens and the discovered metadata, as one
  value in `keys.json` under `mcp:<id>:@oauth`, bound to the server's address. A sign-in kept for another address counts
  as none, so a token never follows a server to a new address; a custom server's sign-in goes when its address
  changes, and every server's when it is removed or uninstalled. A refresh the server refuses drops the tokens, and the
  server then asks to be signed in again.
- **A recommended server signs in** when its plugin says `oauth: true` (a remote one, with no key). **A custom server**
  added by address may be signed in to from its form; one that answers 401 with no header given is said to ask for a
  sign-in.

## Reason

- It is what the MCP specification asks of a client, and what the vendors' servers expect: every one in the catalogue
  publishes its metadata and takes dynamic registration.
- The person's browser holds their sessions, password manager and second factor; the Studio never sees a password.
- A loopback redirect is the native app's way (RFC 8252); it needs no address of the Studio's own on the web.

## Cost

- A vendor that allows only clients it registered by hand refuses the Studio: Figma's registration answers 403, so it
  is not in the catalogue.
- Signing in is a round trip through the browser, and a sign-in that lapses (a refresh refused) needs the person again.
- The tokens are not revoked at the server when a server is removed; they are forgotten, and expire there.
- A sign-in kept for a server is shared by every project and every agent, as a key is.
