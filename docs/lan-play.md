# LAN play

LAN play lets several Macs on the same private network join one saved-world
server. Each Mac needs **Growtopia Offline.app** and the supported Growtopia client.
The host keeps every world, player save and GrowID; joining players create a
GrowID on the host's server.

## Host

1. Open **Growtopia Offline.app**.
2. Tick **Let friends on my network join**.
3. Click **Play**.
4. When the game is running, click **Copy Invite** and send the invite to
   friends on the same network.

The invite contains the host's private IPv4 address and a 64-character
capability. Keep it within the group you want to admit. It admits any number
of Macs while the host session is running.

The server only answers addresses that have presented the invite: the login
web server returns 403 and the game port disconnects anyone else. The invite
only admits an address. Registering and logging in from another Mac always
needs a GrowID password, and the passwordless launch ticket is issued only to
the host's own client. A friend can't take over a save made before GrowIDs
existed: the host's first login claims it. Clients that
don't log in within 30 seconds are disconnected, and saved logins expire
after 90 days without use.

The login page and game traffic are plain HTTP and ENet, as in the original
game. Anyone who can watch the network can read them, so host only on a
network you trust.

## Join

1. Open **Growtopia Offline.app** and click **Join a Friend…**.
2. Paste the complete `growtopia-lan://…` invite and click **Join**.
3. In Growtopia, click **Play Online** and create a GrowID on the host's server
   (or log in, if you've played there before).

The launcher restricts the joining client to the invited IPv4 address. Normal
single-player launches stay restricted to loopback. After login, the host hands
the client off to the address on the friend's subnet, or to the invite's
address when nothing matches (for example over a VPN).

## Command-line equivalent

The host can run:

```sh
./tools/run-offline-lab.sh --lan
```

The ready line prints the LAN address and invite token. A joining Mac can
run:

```sh
./tools/join-lan.sh --server 192.168.1.20 --invite TOKEN
```

Allow inbound UDP port 16999 and TCP port 17000 in the host firewall if macOS
prompts for it. The two ports must reach the same host.

## Internet play

The protocol can cross routed networks, but this checkpoint is intended for a
trusted LAN. A private mesh VPN such as Tailscale or ZeroTier can make remote
friends appear on one private network and avoids exposing the login shim and
game port publicly. Direct router forwarding would require TCP 17000 and UDP
16999, a reachable public IPv4 address, and firewall rules; carrier-grade NAT
may make that impossible. The login and game transport have not been hardened
for hostile public traffic, so direct public hosting is not presented as a
safe launcher option yet.
