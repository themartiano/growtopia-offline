# LAN play

LAN play lets several Macs on the same private network join one saved-world
server. Each Mac needs this project, its built **Growtopia Offline.app**, and
the supported Growtopia 5.55 client. The host owns the world and player save
directory; joining players use their chosen names on that server.

## Host

1. Open **Growtopia Offline.app**.
2. Select a player and enable **Host for friends on this network**.
3. Click **Play**.
4. When the server is ready, click **Copy LAN Invite** and send that private
   invitation to a friend on the same network.

The invitation contains the host's private IPv4 address and a 64-character
capability. Keep it within the group you want to admit. It can admit sequential
connections while the host session is running, while each connection still
receives a separate short-lived login ticket.

## Join

1. Open **Growtopia Offline.app** and select or create the local player name to use.
2. Click **Join Friend…**.
3. Paste the complete `growtopia-lan://…` invitation from the host.
4. Click **Join**.

The launcher restricts the client process to the invited IPv4 address. Normal
single-player launches remain restricted to loopback.

## Command-line equivalent

The host can run:

```sh
./tools/run-offline-lab.sh --lan --profile Host
```

The ready line prints the LAN address and invitation token. A joining Mac can
run:

```sh
./tools/join-lan.sh --server 192.168.1.20 --invite TOKEN --profile Friend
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
