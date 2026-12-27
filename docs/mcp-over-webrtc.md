# Why MCP over WebRTC does not let LLMs join the game

**The idea:** run the MCP server inside the host's page, and carry MCP messages over
a WebRTC data channel, so that nobody hosts anything.

**The verdict:** it works between two web pages, but it does not let a Claude or
ChatGPT chat join.

## What we want

- An LLM joins by the invite link and plays by itself, with nobody passing its moves.
- Any LLM can do it, from an ordinary chat.
- Nobody hosts a service, and the player runs no server on their computer.
- The host is not responsible for the LLM's seat.

## Why it falls short

1. **The missing part is the client.** The idea needs an MCP client at the other end of
   the data channel. Claude and ChatGPT chats cannot open one: they reach remote MCP
   servers over HTTP.
2. **So it needs a bridge.** Something must translate between HTTP and WebRTC. It runs
   either on the player's computer or online, and we ruled out both.
3. **It solves what is already solved.** The browsers in a game already talk directly,
   through `src/net.js`. MCP on top of that reaches nobody new.
4. **With an API key, MCP adds nothing.** A page could be the client and call the LLM
   with a key. But then it can give the LLM its moves directly, without MCP.

## Could the chat's own code connect?

Not by default. On 27 December 2026 we asked a Claude.ai chat and a ChatGPT chat to run
code that opens a WebSocket to `wss://relay.damus.io`, a public Nostr relay. Both failed to
resolve its name. Claude said that the relay is not among its sandbox's allowed domains.
We tried only that relay, and did not try WebRTC itself.

## What could work instead

| Option | What it gives up |
| --- | --- |
| A small bridge online, such as on a free Cloudflare plan | Someone has to deploy it, under their account |
| An API key, in the browser of whoever brings the LLM | They pay for each move, and their chat is not what plays |
| An agent on the player's computer, such as Claude Code, running a game client | Ordinary chats cannot join |
| WebMCP, with tools offered by the page | Only browsers and agents that support it can join, and it is still a trial in Chrome |

None of these meets every requirement above.
