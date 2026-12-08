// 카카오 로그인 (REST API 방식). https://developers.kakao.com/docs/latest/ko/kakaologin/rest-api
const AUTH_URL = 'https://kauth.kakao.com/oauth/authorize';
const TOKEN_URL = 'https://kauth.kakao.com/oauth/token';
const ME_URL = 'https://kapi.kakao.com/v2/user/me';

export function kakaoAuthorizeUrl({ restKey, redirectUri }, state) {
  const p = new URLSearchParams({ response_type: 'code', client_id: restKey, redirect_uri: redirectUri, state });
  return `${AUTH_URL}?${p}`;
}

export async function kakaoProfile({ restKey, clientSecret, redirectUri }, code, fetchImpl = fetch) {
  const form = new URLSearchParams({ grant_type: 'authorization_code', client_id: restKey, redirect_uri: redirectUri, code });
  if (clientSecret) form.set('client_secret', clientSecret);
  const tokenRes = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: form,
  });
  if (!tokenRes.ok) throw new Error(`카카오 토큰 발급 실패 (${tokenRes.status})`);
  const { access_token: accessToken } = await tokenRes.json();
  const meRes = await fetchImpl(ME_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!meRes.ok) throw new Error(`카카오 사용자 정보 조회 실패 (${meRes.status})`);
  const me = await meRes.json();
  const nickname = me.kakao_account?.profile?.nickname || me.properties?.nickname || '카카오 사용자';
  return { providerId: String(me.id), nickname };
}
