import { createServer } from 'node:http';
import { openDb, seed } from './db.js';
import { createHandler } from './app.js';

const env = process.env;
const port = Number(env.PORT) || 3000;
const db = openDb(env.DB_FILE || 'data/coupons.db');
seed(db);

const config = {
  kakao: env.KAKAO_REST_API_KEY ? {
    restKey: env.KAKAO_REST_API_KEY,
    clientSecret: env.KAKAO_CLIENT_SECRET,
    redirectUri: env.KAKAO_REDIRECT_URI || `http://localhost:${port}/auth/kakao/callback`,
  } : null,
  adminKakaoIds: (env.ADMIN_KAKAO_IDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  devLogin: env.DEV_LOGIN === '1',
};

createServer(createHandler(db, config)).listen(port, () => {
  console.log(`무료쿠폰포털 서버: http://localhost:${port}`);
  console.log(`카카오 로그인: ${config.kakao ? '켜짐' : '꺼짐 (KAKAO_REST_API_KEY 없음)'}, 개발용 로그인: ${config.devLogin ? '켜짐' : '꺼짐'}`);
});
