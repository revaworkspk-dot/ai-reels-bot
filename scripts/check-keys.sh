#!/usr/bin/env bash
# Verifies each secret with a harmless read-only call. Prints only ✅/❌ and non-secret facts.
set -u
S="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
fails=0
row() { echo "| $1 | $2 | $3 |" | tee -a "$S"; [ "$2" = "❌" ] && fails=$((fails+1)); return 0; }
{ echo "## 🔑 Key check"; echo; echo "| Key | OK | Detail |"; echo "|---|---|---|"; } | tee -a "$S"
jqr() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)" 2>/dev/null; }

# ElevenLabs (voice id from the channel profile overrides the variable). CHANNEL picks the profile (default: ai).
cfg_voice=$(python3 -c "import json,os;print(json.load(open('channels/%s/profile.json' % (os.environ.get('CHANNEL') or 'ai'))).get('voice_id',''))" 2>/dev/null)
[ -n "$cfg_voice" ] && ELEVENLABS_VOICE_ID="$cfg_voice"
if [ -z "${ELEVENLABS_API_KEY:-}" ]; then row ELEVENLABS_API_KEY ❌ "missing"; else
  out=$(curl -s -H "xi-api-key: $ELEVENLABS_API_KEY" https://api.elevenlabs.io/v1/user/subscription)
  tier=$(echo "$out" | jqr "d.get('tier','')")
  [ -n "$tier" ] && row ELEVENLABS_API_KEY ✅ "plan: $tier, credits left: $(echo "$out" | jqr "d['character_limit']-d['character_count']")" || row ELEVENLABS_API_KEY ❌ "rejected"
  if [ -n "${ELEVENLABS_VOICE_ID:-}" ]; then
    vn=$(curl -s -H "xi-api-key: $ELEVENLABS_API_KEY" "https://api.elevenlabs.io/v1/voices/$ELEVENLABS_VOICE_ID" | jqr "d.get('name','')")
    [ -n "$vn" ] && row ELEVENLABS_VOICE_ID ✅ "voice: $vn" || row ELEVENLABS_VOICE_ID ❌ "voice not found"
  else row ELEVENLABS_VOICE_ID ❌ "missing"; fi
fi

# Claude
t="${CLAUDE_CODE_OAUTH_TOKEN:-}"
if [ -z "$t" ]; then row CLAUDE_CODE_OAUTH_TOKEN ❌ "missing"
elif [[ "$t" != sk-ant-oat01-* ]]; then row CLAUDE_CODE_OAUTH_TOKEN ❌ "wrong value (should start sk-ant-oat01-, length ${#t})"
else
  out=$(claude -p "Reply with just: ok" --output-format json --max-turns 1 2>/dev/null)
  r=$(echo "$out" | jqr "('ERR '+d.get('result','')) if d.get('is_error') else 'ok'")
  model=$(echo "$out" | jqr "', '.join((d.get('modelUsage') or {}).keys()) or '?'")
  [ "$r" = "ok" ] && row CLAUDE_CODE_OAUTH_TOKEN ✅ "logged in to your Claude plan · default model: $model" || row CLAUDE_CODE_OAUTH_TOKEN ❌ "${r:0:120}"
fi

# R2
if [ -z "${R2_ACCESS_KEY_ID:-}" ] || [ -z "${R2_SECRET_ACCESS_KEY:-}" ] || [ -z "${R2_ACCOUNT_ID:-}" ]; then row "R2 keys" ❌ "one of R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY missing"; else
  echo "ok $(date -u)" > keycheck.txt
  if AWS_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY AWS_DEFAULT_REGION=auto \
     AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required \
     aws s3 cp keycheck.txt s3://ai-reels-media/_keycheck.txt --endpoint-url "https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com" --only-show-errors; then
    code=$(curl -s -o /dev/null -w '%{http_code}' https://media.reva-works.com/_keycheck.txt)
    row "R2 keys" ✅ "upload works; public link HTTP $code"
  else row "R2 keys" ❌ "upload rejected"; fi
fi

# Discord
if [ -z "${DISCORD_BOT_TOKEN:-}" ]; then row DISCORD_BOT_TOKEN ❌ "missing"; else
  app=$(curl -s -H "Authorization: Bot $DISCORD_BOT_TOKEN" https://discord.com/api/v10/applications/@me)
  aid=$(echo "$app" | jqr "d.get('id','')"); vk=$(echo "$app" | jqr "d.get('verify_key','')"); an=$(echo "$app" | jqr "d.get('name','')")
  if [ -n "$aid" ]; then
    row DISCORD_BOT_TOKEN ✅ "bot: $an"
    [ "${DISCORD_APP_ID:-}" = "$aid" ] && row DISCORD_APP_ID ✅ "matches the bot" || row DISCORD_APP_ID ❌ "does not match the bot's Application ID"
    [ "${DISCORD_PUBLIC_KEY:-}" = "$vk" ] && row DISCORD_PUBLIC_KEY ✅ "matches the bot" || row DISCORD_PUBLIC_KEY ❌ "does not match the bot's Public Key"
    ch=$(curl -s -H "Authorization: Bot $DISCORD_BOT_TOKEN" "https://discord.com/api/v10/channels/${DISCORD_CHANNEL_ID:-0}" | jqr "d.get('name','')")
    [ -n "$ch" ] && row DISCORD_CHANNEL_ID ✅ "channel: #$ch" || row DISCORD_CHANNEL_ID ❌ "bot can't see that channel (wrong ID?)"
  else row DISCORD_BOT_TOKEN ❌ "rejected (reset the token and update the secret)"; fi
fi

# GitHub dispatch token
if [ -z "${GH_DISPATCH_TOKEN:-}" ]; then row GH_DISPATCH_TOKEN ❌ "missing"; else
  code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $GH_DISPATCH_TOKEN" -H "Accept: application/vnd.github+json" \
    "https://api.github.com/repos/$GITHUB_REPOSITORY/actions/workflows")
  [ "$code" = "200" ] && row GH_DISPATCH_TOKEN ✅ "can access this repo's Actions" || row GH_DISPATCH_TOKEN ❌ "HTTP $code (check repo access + Actions permission)"
fi

# Cloudflare
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then row CLOUDFLARE_API_TOKEN ❌ "missing"; else
  st=$(curl -s -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" https://api.cloudflare.com/client/v4/user/tokens/verify | jqr "d.get('result',{}).get('status','')")
  if [ "$st" = "active" ]; then
    H="Authorization: Bearer $CLOUDFLARE_API_TOKEN"
    accts=$(curl -s -H "$H" "https://api.cloudflare.com/client/v4/accounts" | jqr "len(d.get('result') or [])")
    w=$(curl -s -o /dev/null -w '%{http_code}' -H "$H" "https://api.cloudflare.com/client/v4/accounts/${R2_ACCOUNT_ID:-x}/workers/scripts")
    z=$(curl -s -H "$H" "https://api.cloudflare.com/client/v4/zones?name=reva-works.com" | jqr "len(d.get('result') or [])")
    detail="active; accounts visible: ${accts:-0}; Workers access on your account: HTTP $w; zone reva-works.com visible: ${z:-0}"
    [ "$w" = "200" ] && [ "${z:-0}" != "0" ] && row CLOUDFLARE_API_TOKEN ✅ "$detail" || row CLOUDFLARE_API_TOKEN ❌ "$detail"
  else row CLOUDFLARE_API_TOKEN ❌ "not valid"; fi
fi

# Real-world asset sources
if [ -z "${BRAVE_API_KEY:-}" ]; then row BRAVE_API_KEY ❌ "missing (official-site image search off)"; else
  n=$(curl -s -H "X-Subscription-Token: $BRAVE_API_KEY" -H "Accept: application/json" "https://api.search.brave.com/res/v1/images/search?q=amazon+warehouse&count=3" | jqr "len(d.get('results') or [])")
  [ "${n:-0}" -gt 0 ] && row BRAVE_API_KEY ✅ "image search works" || row BRAVE_API_KEY ❌ "rejected or no results"
fi
if [ -z "${PEXELS_API_KEY:-}" ]; then row PEXELS_API_KEY "➖" "optional, not set"; else
  n=$(curl -s -H "Authorization: $PEXELS_API_KEY" "https://api.pexels.com/videos/search?query=warehouse&per_page=3" | jqr "len(d.get('videos') or [])")
  [ "${n:-0}" -gt 0 ] && row PEXELS_API_KEY ✅ "video search works" || row PEXELS_API_KEY ❌ "rejected"
fi
if [ -z "${PIXABAY_API_KEY:-}" ]; then row PIXABAY_API_KEY "➖" "optional, not set"; else
  n=$(curl -s "https://pixabay.com/api/videos/?key=$PIXABAY_API_KEY&q=city&per_page=3" | jqr "len(d.get('hits') or [])")
  [ "${n:-0}" -gt 0 ] && row PIXABAY_API_KEY ✅ "video search works" || row PIXABAY_API_KEY ❌ "rejected"
fi

# Publishing
if [ -z "${YT_REFRESH_TOKEN:-}" ]; then row "YouTube keys" "➖" "not set yet (YT_CLIENT_ID / YT_CLIENT_SECRET / YT_REFRESH_TOKEN)"; else
  at=$(curl -s https://oauth2.googleapis.com/token -d client_id="$YT_CLIENT_ID" -d client_secret="$YT_CLIENT_SECRET"        -d refresh_token="$YT_REFRESH_TOKEN" -d grant_type=refresh_token | jqr "d.get('access_token','')")
  if [ -n "$at" ]; then
    ch=$(curl -s -H "Authorization: Bearer $at" "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true" | jqr "(d.get('items') or [{}])[0].get('snippet',{}).get('title','')")
    row "YouTube keys" ✅ "channel: ${ch:-(token ok; add youtube.readonly scope to see the name)}"
  else row "YouTube keys" ❌ "refresh failed (check client id/secret/refresh token; app must be 'In production')"; fi
fi
if [ -z "${META_PAGE_TOKEN:-}" ]; then row "Meta keys" "➖" "not set yet (META_PAGE_TOKEN / META_PAGE_ID / IG_USER_ID)"; else
  pg=$(curl -s "https://graph.facebook.com/v23.0/${META_PAGE_ID:-me}?fields=name&access_token=$META_PAGE_TOKEN" | jqr "d.get('name','')")
  [ -n "$pg" ] && row META_PAGE_ID ✅ "Facebook Page: $pg" || row META_PAGE_ID ❌ "token can't read the Page"
  ig=$(curl -s "https://graph.facebook.com/v23.0/${IG_USER_ID:-0}?fields=username&access_token=$META_PAGE_TOKEN" | jqr "d.get('username','')")
  [ -n "$ig" ] && row IG_USER_ID ✅ "Instagram: @$ig" || row IG_USER_ID ❌ "token can't read the Instagram account"
fi

# Channel profiles (files only, no keys)
prof=$(python3 pipeline/profile.py check 2>&1) && row "Channel profiles" ✅ "$prof" || row "Channel profiles" ❌ "$(echo "$prof" | head -3 | tr '\n' ' ')"

echo | tee -a "$S"; [ $fails = 0 ] && echo "**All keys OK ✅**" | tee -a "$S" || echo "**$fails problem(s) ❌**" | tee -a "$S"
exit 0
