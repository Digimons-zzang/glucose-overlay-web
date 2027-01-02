# Glucose Overlay

브라우저에서 실행하는 혈당 정보 오버레이 스크립트입니다.

## 웨일 북마크에 등록

1. 웨일에서 아무 페이지나 북마크로 추가합니다.
2. 북마크 편집에서 이름을 `혈당 모니터`로 바꿉니다.
3. URL 주소를 아래 한 줄로 교체하고 저장합니다.

```javascript
javascript:(()=>{let s=document.createElement('script');s.src='https://raw.githubusercontent.com/Digimons-zzang/glucose-overlay-web/main/glucose-monitor.js?v=20270103-rapid-up-fix1';document.head.appendChild(s)})()
```

4. 혈당 정보를 표시하는 웹페이지를 연 뒤 해당 북마크를 실행합니다.

주의: 이 스크립트는 현재 페이지의 텍스트를 읽어 표시하는 보조 도구이며 의료기기가 아닙니다. 숫자나 문구를 잘못 인식할 수 있으므로 연속혈당측정기와 공식 앱의 알람을 반드시 유지하세요.
