export function serverStatistics(players,{uptimeSeconds}={}) {
  if(!Number.isFinite(uptimeSeconds)||uptimeSeconds<0)throw Error("Invalid server uptime");
  const online=[...players].filter(player=>player?.loggedIn);
  const worlds=new Set(online.filter(player=>player.inWorld&&typeof player.worldName==="string"&&player.worldName).map(player=>player.worldName));
  let seconds=Math.floor(uptimeSeconds);
  const days=Math.floor(seconds/86400);seconds%=86400;
  const hours=Math.floor(seconds/3600);seconds%=3600;
  const minutes=Math.floor(seconds/60);seconds%=60;
  return `Local server uptime: ${days} days, ${hours} hours, ${minutes} mins, ${seconds} secs\nPlayers online: ${online.length}\nWorlds active: ${worlds.size}`;
}
