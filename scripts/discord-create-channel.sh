#!/usr/bin/env bash
# Create a text channel in the bot's Discord server (next to the existing #reels channel) and print its ID.
# Usage: scripts/discord-create-channel.sh <name> [topic]
# Needs: DISCORD_BOT_TOKEN, DISCORD_CHANNEL_ID (an existing channel in the server). The bot needs "Manage Channels".
# Safe to run twice: if a text channel with that name already exists, its ID is printed and nothing is created.
set -euo pipefail
name="$(echo "$1" | tr '[:upper:] ' '[:lower:]-' | tr -cd 'a-z0-9_-')"
topic="${2:-}"
S="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
api="https://discord.com/api/v10"
auth="Authorization: Bot ${DISCORD_BOT_TOKEN:?missing}"
[ -n "$name" ] || { echo "bad channel name"; exit 1; }
base=$(curl -s -H "$auth" "$api/channels/${DISCORD_CHANNEL_ID:?missing}")
guild=$(echo "$base" | python3 -c "import json,sys; print(json.load(sys.stdin).get('guild_id',''))")
parent=$(echo "$base" | python3 -c "import json,sys; print(json.load(sys.stdin).get('parent_id') or '')")
[ -n "$guild" ] || { echo "❌ Could not read the server from the existing channel." | tee -a "$S"; exit 1; }
existing=$(curl -s -H "$auth" "$api/guilds/$guild/channels" | NAME="$name" python3 -c "
import json,os,sys
d=json.load(sys.stdin)
print(next((c['id'] for c in d if isinstance(c,dict) and c.get('type')==0 and c.get('name')==os.environ['NAME']), '') if isinstance(d,list) else '')")
if [ -n "$existing" ]; then
  echo "✅ #$name already exists - channel ID: $existing" | tee -a "$S"; exit 0
fi
body=$(NAME="$name" TOPIC="$topic" PARENT="$parent" python3 -c "
import json,os
b={'name':os.environ['NAME'],'type':0}
if os.environ['TOPIC']: b['topic']=os.environ['TOPIC'][:1000]
if os.environ['PARENT']: b['parent_id']=os.environ['PARENT']
print(json.dumps(b))")
code=$(curl -s -o resp.json -w '%{http_code}' -X POST -H "$auth" -H "Content-Type: application/json" "$api/guilds/$guild/channels" --data "$body")
if [ "$code" = "201" ] || [ "$code" = "200" ]; then
  id=$(python3 -c "import json; print(json.load(open('resp.json'))['id'])")
  echo "✅ Created #$name - channel ID: $id" | tee -a "$S"
else
  msg=$(python3 -c "import json; print(json.load(open('resp.json')).get('message',''))" 2>/dev/null || true)
  echo "❌ Discord refused (HTTP $code: $msg). The bot needs the 'Manage Channels' permission in the server." | tee -a "$S"; exit 1
fi
