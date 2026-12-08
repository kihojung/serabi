// 웹에서는 같은 서버의 API를 쓰고, Capacitor 앱 안에서는 운영 서버 주소를 씁니다.
window.API_BASE = window.Capacitor ? 'https://ourclub.co.kr' : '';
