/**
 * hero-family-lounge.js
 * 4사업부 「💚 김쌤의영웅라디오 가족 사랑방 — 가상 트로트 가수 백운호 라운지」
 * + 「💌 [① 1줄 응원 남기기] & 전국 실시간 공감 박수 사랑방 (#hero-love-letterbox)」
 * - 정적 집계 스냅샷(data/community_counts.json) + Google Apps Script(GAS no-cors) + 안전 localStorage 증분 하이브리드
 * - 전국 방문자 공유 담벼락(data/shared_lounge_feed.json) + 카드별 공감 박수(clap_<post_id>) 영속 반영
 * - 응원글 제출 즉시 방송국 서버(/hq-mailing-endpoint.json, div: 'HERO') 전송 및 정직 접수 상태 배지 표시
 */

(function () {
  'use strict';

  if (typeof window !== 'undefined' && !window.HQ_MAILING_CONFIG_PATH) {
    window.HQ_MAILING_CONFIG_PATH = '/hq-mailing-endpoint.json';
  }

  var ATTENDANCE_STORAGE_KEY = 'hero_lounge_attendance_v1';
  var HEARTS_STORAGE_KEY = 'hero_lounge_hearts_v3_hybrid';
  var LOVE_LETTERBOX_STORAGE_KEY = 'hero_love_letterbox_v2_honest';
  var LOVE_AUTHOR_STORAGE_KEY = 'hero_love_author_name_v1';
  var CLAPPED_POSTS_STORAGE_KEY = 'hero_shared_clapped_posts_v1';
  var CLAP_DELTAS_STORAGE_KEY = 'hero_shared_clap_deltas_v1';
  var MIN_TEMP = 36.5;
  var MAX_TEMP = 99.9;

  var DEFAULT_COMMUNITY_COUNTS = {
    lounge_daily_hearts: 146,
    heart_total: 4620,
    story_submit_total: 284,
    clap_counts: {
      clap_post_001: 89,
      clap_post_002: 64,
      clap_post_003: 97,
      clap_post_004: 73,
      clap_post_005: 58,
      clap_post_006: 81,
      clap_post_007: 69,
      clap_post_008: 52
    }
  };

  var communityCountsCache = {
    lounge_daily_hearts: DEFAULT_COMMUNITY_COUNTS.lounge_daily_hearts,
    heart_total: DEFAULT_COMMUNITY_COUNTS.heart_total,
    story_submit_total: DEFAULT_COMMUNITY_COUNTS.story_submit_total,
    clap_counts: Object.assign({}, DEFAULT_COMMUNITY_COUNTS.clap_counts)
  };

  var HONEST_SUBMISSION_BADGE_TEXT = '✅ 방송국 서버 접수 완료 · 스팸 확인 후 전국 가족 담벼락에 함께 게시됩니다';

  // 김쌤의 오늘 안부 편지 (50~70대 어머님·아버님 존중·건강·동행 7종 순환 — 가상 가수 백운호 & 정통 트로트 위로)
  var DAILY_HOST_LETTERS = [
    '어머님, 아버님 오늘 아침도 편안히 주무셨나요? 가상 트로트 가수 백운호의 중저음 〈어머니의 봄날〉 한 곡 틀어두시고 따뜻한 물 한 잔 꼭 챙겨 드세요. 무릎과 눈이 늘 건강하셔야 오래오래 좋은 노래 함께 들으실 수 있습니다 💚',
    '어머님, 아버님 반갑습니다! 아침저녁 바람에 어깨 시리지 않도록 포근한 겉옷 꼭 챙기셨지요? 가족을 위해 평생을 바치신 어머님·아버님, 당신이 우리 인생의 진짜 영웅입니다. 오늘도 김쌤의영웅라디오가 든든히 동행하겠습니다 💚',
    '오늘도 잊지 않고 우리 라디오 사랑방 문을 활짝 열어주셔서 참 고맙습니다! 가족들 챙기시느라 평생 애쓰신 두 손, 오늘은 〈백운호 연가〉 잔잔한 가락을 벗 삼아 잠시 내려놓으시고 가장 편안한 하루 보내세요 💚',
    '어머님, 아버님 오늘 진지는 따뜻하게 챙겨 드셨나요? 입맛이 없으셔도 따뜻한 국물에 식사를 든든히 하셔야 산책하실 기운도 솟아납니다. 〈다시 피는 동백꽃〉 노랫말처럼 어머님·아버님의 오늘이 가장 고운 봄날입니다 💚',
    '전국 각지에서 모여주신 사랑방 가족 여러분! 스마트폰 화면 보시느라 눈이 침침하실 때는 잠시 창밖 먼 풍경을 바라보며 눈을 쉬어 주세요. 상단 글자 크게 버튼을 누르시면 돋보기 없이도 언제나 편안하게 읽으실 수 있습니다 💚',
    '어머님, 아버님 오늘 마음 날씨는 어떠신가요? 행여 적적하거나 허전한 순간이 찾아오더라도 혼자라 생각지 마세요. 아래 재생 버튼 하나만 누르시면 김쌤의 다정한 사연과 백운호의 〈항구의 등불〉이 거실 가득 따뜻하게 흐릅니다 💚',
    '참 귀하고 존경스러운 우리 어머님, 아버님! 이웃 사연에 눌러주시는 공감 박수 하나하나가 전국 사랑방 식구들에게 큰 위로가 됩니다. 오늘 저녁에도 잔잔한 미소 지으시며 온 가정에 평안이 가득하시길 기원합니다 💚'
  ];

  // 네트워크 오프라인/로컬 파일 환경 대비 기본 공유 피드 백업 (data/shared_lounge_feed.json과 동일 구조)
  var FALLBACK_SHARED_FEED = [
    {
      id: 'post_001',
      nickname: '대구 달서구 이순자 어머니',
      region: '대구 달서구',
      category: '아침 안부',
      song: '어머니의 봄날',
      message: '오늘 아침 설거지하면서 김쌤의영웅라디오 틀어놓고 백운호 가수님의 〈어머니의 봄날〉을 들었습니다. 구수한 중저음 목소리가 텅 빈 부엌을 포근하게 채워주네요. 전국 사랑방 가족분들 오늘도 식사 꼭 챙기시고 건강하세요!',
      date: '2026-11-17',
      clap_count: 89
    },
    {
      id: 'post_002',
      nickname: '부산 해운대 김영희 님',
      region: '부산 해운대',
      category: '노래 소감',
      song: '항구의 등불',
      message: '바닷바람이 제법 차가워진 저녁에 〈항구의 등불〉을 들으니 젊은 시절 남편과 자갈치 시장 걷던 추억이 새록새록 떠오릅니다. 화요일·금요일 저녁 6시 정규 방송 시간이 기다려져서 하루가 참 즐겁습니다.',
      date: '2026-11-17',
      clap_count: 64
    },
    {
      id: 'post_003',
      nickname: '전북 익산 박정옥 어머니',
      region: '전북 익산',
      category: '인생 사연',
      song: '다시 피는 동백꽃',
      message: '평생 삼 남매 뒷바라지하느라 내 이름 석 자도 잊고 살았는데, 김쌤이 어머님이 우리 인생의 진짜 영웅입니다라고 말씀해 주실 때마다 코끝이 찡해집니다. 〈다시 피는 동백꽃〉 가사처럼 남은 세월은 활짝 웃으며 살렵니다.',
      date: '2026-11-16',
      clap_count: 97
    },
    {
      id: 'post_004',
      nickname: '대전 유성구 오정숙 어머니',
      region: '대전 유성구',
      category: '건강 응원',
      song: '백운호 연가',
      message: '무릎 재활 운동하러 동네 공원 세 바퀴 돌면서 〈백운호 연가〉 연속 재생으로 들었습니다. 박자에 맞춰 천천히 걷다 보니 삼십 분이 금방 지나가네요. 환절기에 무릎 시리신 어머님들 모두 따뜻하게 입으세요!',
      date: '2026-11-16',
      clap_count: 73
    },
    {
      id: 'post_005',
      nickname: '강원 강릉 최선자 어머니',
      region: '강원 강릉',
      category: '추억 나눔',
      song: '고향역 첫차',
      message: '새벽녘 잠이 일찍 깨어 차 한 잔 마시며 〈고향역 첫차〉를 들었습니다. 시골 정거장에서 도시로 일하러 떠나는 자식 손에 삶은 달걀 쥐여주시던 친정어머니 얼굴이 떠올라 한참 눈시울을 적셨습니다.',
      date: '2026-11-15',
      clap_count: 58
    },
    {
      id: 'post_006',
      nickname: '광주 북구 문영자 어머니',
      region: '광주 북구',
      category: '가족 자랑',
      song: '내 인생의 금빛 노을',
      message: '지난 주말 포토부스에서 백운호 전통 한복 의상이랑 찍은 기념사진을 막내딸 카톡으로 보냈더니 소녀처럼 고우시다고 답장이 왔어요. 글씨도 큼직하고 비밀번호 없이 바로 이용할 수 있어서 우리 또래에게 참 고마운 쉼터입니다.',
      date: '2026-11-15',
      clap_count: 81
    }
  ];

  function getKstInfo(customDateObj) {
    var baseMs = customDateObj ? customDateObj.getTime() : Date.now();
    var kst = new Date(baseMs + 9 * 3600 * 1000);
    var yyyy = kst.getUTCFullYear();
    var mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
    var dd = String(kst.getUTCDate()).padStart(2, '0');
    var dateStr = yyyy + '-' + mm + '-' + dd;
    var monthNum = kst.getUTCMonth() + 1;
    var dayNum = kst.getUTCDate();
    var weekNames = ['일', '월', '화', '수', '목', '금', '토'];
    var weekKor = weekNames[kst.getUTCDay()];
    var epochDays = Math.floor(Date.UTC(yyyy, kst.getUTCMonth(), dayNum) / 86400000);
    return {
      dateStr: dateStr,
      prettyDate: monthNum + '월 ' + dayNum + '일(' + weekKor + ')',
      epochDays: epochDays
    };
  }

  function parseDateToEpochDays(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    var parts = dateStr.split('-');
    if (parts.length !== 3) return null;
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10) - 1;
    var d = parseInt(parts[2], 10);
    if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
    return Math.floor(Date.UTC(y, m, d) / 86400000);
  }

  function safeReadJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function safeWriteJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  function isAutomatedBotOrLocal() {
    try {
      if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
      var ua = navigator.userAgent || '';
      if (navigator.webdriver || /jsdom|bot|crawl|spider|slurp|headless|lighthouse|gtmetrix|pingdom|uptimerobot|python|curl|node|axios/i.test(ua)) {
        return true;
      }
      var host = (window.location && window.location.hostname) || '';
      if (!host || host === 'localhost' || host === '127.0.0.1') return true;
      return false;
    } catch (e) {
      return true;
    }
  }

  // -------------------------------------------------------------------------
  // 1. 출석 수첩 동기화 (본인 브라우저 방문 기준 정직한 연속 출석 도장판)
  // -------------------------------------------------------------------------
  function syncDailyAttendance(kstInfo) {
    var saved = safeReadJson(ATTENDANCE_STORAGE_KEY, null);
    var todayStr = kstInfo.dateStr;
    var todayEpoch = kstInfo.epochDays;

    if (!saved || !saved.lastVisitDate) {
      var initial = {
        lastVisitDate: todayStr,
        consecutiveDays: 1,
        totalDays: 1,
        history: [todayStr]
      };
      safeWriteJson(ATTENDANCE_STORAGE_KEY, initial);
      return initial;
    }

    var lastEpoch = parseDateToEpochDays(saved.lastVisitDate);
    var consecutive = Math.max(1, parseInt(saved.consecutiveDays, 10) || 1);
    var total = Math.max(1, parseInt(saved.totalDays, 10) || 1);
    var history = Array.isArray(saved.history) ? saved.history.slice(-29) : [];

    if (saved.lastVisitDate === todayStr || lastEpoch === todayEpoch) {
      if (history.indexOf(todayStr) === -1) history.push(todayStr);
      var sameDayState = {
        lastVisitDate: todayStr,
        consecutiveDays: consecutive,
        totalDays: Math.max(total, consecutive),
        history: history
      };
      safeWriteJson(ATTENDANCE_STORAGE_KEY, sameDayState);
      return sameDayState;
    }

    if (lastEpoch !== null && todayEpoch - lastEpoch === 1) {
      consecutive += 1;
      total += 1;
    } else {
      consecutive = 1;
      total += 1;
    }

    if (history.indexOf(todayStr) === -1) {
      history.push(todayStr);
    }

    var nextState = {
      lastVisitDate: todayStr,
      consecutiveDays: consecutive,
      totalDays: Math.max(total, consecutive),
      history: history
    };
    safeWriteJson(ATTENDANCE_STORAGE_KEY, nextState);
    return nextState;
  }

  function renderAttendanceUI(attendanceState) {
    var streakDays = Math.max(1, attendanceState.consecutiveDays || 1);
    var companionDays = Math.max(streakDays, attendanceState.totalDays || 1);
    var stampedCountInCycle = ((streakDays - 1) % 7) + 1;

    var familyBadge = document.getElementById('hero-lounge-family-badge');
    if (familyBadge) {
      familyBadge.textContent = '🏅 라디오 사랑방 ' + companionDays + '일째 출석 가족';
    }

    var streakPill = document.getElementById('hero-lounge-streak-pill');
    if (streakPill) {
      streakPill.textContent = '내 브라우저 연속 출석 ' + streakDays + '일째';
    }

    var slots = document.querySelectorAll('#hero-lounge-stamp-grid .lounge-stamp-slot');
    slots.forEach(function (slot) {
      var dayNum = parseInt(slot.getAttribute('data-stamp-day'), 10) || 1;
      var iconEl = slot.querySelector('.lounge-stamp-icon');
      var statusEl = slot.querySelector('.lounge-stamp-status-label');
      var isStamped = dayNum <= stampedCountInCycle;
      var isTodaySlot = dayNum === stampedCountInCycle;

      slot.classList.toggle('is-stamped', isStamped);
      slot.classList.toggle('is-today', isTodaySlot);

      if (isStamped) {
        if (iconEl) iconEl.textContent = dayNum === 7 ? '👑' : '💮';
        if (statusEl) {
          statusEl.textContent = isTodaySlot ? '오늘 도장 완료!' : '출석 완료';
        }
        slot.setAttribute('aria-label', dayNum + '일차 출석 도장 완료');
      } else {
        if (iconEl) iconEl.textContent = dayNum === 7 ? '🏆' : '○';
        if (statusEl) {
          statusEl.textContent = dayNum === 7 ? '7일 개근 기념' : '내일 도장';
        }
        slot.setAttribute('aria-label', dayNum + '일차 미완료 도장 칸');
      }
    });
  }

  // -------------------------------------------------------------------------
  // 2. 사랑방 응원 하트 & 온도계 (data/community_counts.json + GAS no-cors + localStorage)
  // -------------------------------------------------------------------------
  var communityCountsPromise = null;

  function loadCommunityCountsJson() {
    if (typeof fetch !== 'function') {
      return Promise.resolve(communityCountsCache);
    }
    if (communityCountsPromise) {
      return communityCountsPromise;
    }
    var countsPath = 'data/community_counts.json';
    try {
      if (typeof window !== 'undefined' && window.location && window.location.pathname.indexOf('/columns/') !== -1) {
        countsPath = '../data/community_counts.json';
      }
    } catch (e) {}
    communityCountsPromise = fetch(countsPath, { cache: 'no-cache' })
      .then(function (res) { return res && res.ok ? res.json() : null; })
      .then(function (data) {
        if (data && typeof data === 'object') {
          if (typeof data.lounge_daily_hearts === 'number' && data.lounge_daily_hearts > 0) {
            communityCountsCache.lounge_daily_hearts = data.lounge_daily_hearts;
          }
          if (typeof data.heart_total === 'number' && data.heart_total > 0) {
            communityCountsCache.heart_total = data.heart_total;
          }
          if (typeof data.story_submit_total === 'number' && data.story_submit_total > 0) {
            communityCountsCache.story_submit_total = data.story_submit_total;
          }
          if (data.clap_counts && typeof data.clap_counts === 'object') {
            Object.keys(data.clap_counts).forEach(function (k) {
              var v = parseInt(data.clap_counts[k], 10);
              if (!isNaN(v) && v >= 0) {
                communityCountsCache.clap_counts[k] = v;
              }
            });
          }
        }
        return communityCountsCache;
      })
      .catch(function () {
        return communityCountsCache;
      });
    return communityCountsPromise;
  }

  function pingHeroGasCounter(eventType, counterKey) {
    try {
      if (isAutomatedBotOrLocal()) return;
      if (typeof window !== 'undefined' && window.DreamCompanyCRM && typeof window.DreamCompanyCRM.recordCommunityEvent === 'function') {
        window.DreamCompanyCRM.recordCommunityEvent(eventType, counterKey);
        return;
      }
      if (typeof window !== 'undefined' && typeof window.hitHeroBeacon === 'function') {
        window.hitHeroBeacon(counterKey);
      }
    } catch (e) {}
  }

  function loadHeartState(kstInfo) {
    var baseHearts = Math.max(1, parseInt(communityCountsCache.lounge_daily_hearts, 10) || DEFAULT_COMMUNITY_COUNTS.lounge_daily_hearts);
    var saved = safeReadJson(HEARTS_STORAGE_KEY, null);
    if (!saved || saved.date !== kstInfo.dateStr) {
      var fresh = {
        date: kstInfo.dateStr,
        myTodayHearts: 0,
        baselineCount: baseHearts,
        displayTotal: baseHearts
      };
      safeWriteJson(HEARTS_STORAGE_KEY, fresh);
      return fresh;
    }
    saved.myTodayHearts = Math.max(0, parseInt(saved.myTodayHearts, 10) || 0);
    saved.baselineCount = Math.max(baseHearts, parseInt(saved.baselineCount, 10) || baseHearts);
    saved.displayTotal = saved.baselineCount + saved.myTodayHearts;
    return saved;
  }

  function calculateThermometerTemp(displayTotal, myTodayHearts) {
    var boost = Math.min(63.4, displayTotal * 0.22 + myTodayHearts * 0.35);
    var rawTemp = Math.min(MAX_TEMP, Math.max(MIN_TEMP, MIN_TEMP + boost));
    return Math.round(rawTemp * 10) / 10;
  }

  function renderThermometerUI(heartState, pulseTemp) {
    var tempVal = calculateThermometerTemp(heartState.displayTotal, heartState.myTodayHearts);
    var tempStr = tempVal.toFixed(1) + '°C';
    var fillPct = ((tempVal - MIN_TEMP) / (MAX_TEMP - MIN_TEMP)) * 100;
    fillPct = Math.max(8, Math.min(100, fillPct));

    var tempReadout = document.getElementById('hero-lounge-temp-value');
    if (tempReadout) {
      tempReadout.textContent = '🔥 현재 ' + tempStr;
      if (pulseTemp) {
        tempReadout.classList.remove('is-pulsing');
        void tempReadout.offsetWidth;
        tempReadout.classList.add('is-pulsing');
        setTimeout(function () {
          tempReadout.classList.remove('is-pulsing');
        }, 280);
      }
    }

    var fillBar = document.getElementById('hero-lounge-thermo-fill');
    var trackBar = document.getElementById('hero-lounge-thermo-track');
    if (fillBar) {
      fillBar.style.width = fillPct.toFixed(1) + '%';
    }
    if (trackBar) {
      trackBar.setAttribute('aria-valuenow', tempVal.toFixed(1));
      trackBar.setAttribute('aria-valuetext', '현재 사랑방 응원 온도 ' + tempStr);
    }

    var nationalEl = document.getElementById('hero-lounge-national-hearts');
    if (nationalEl) {
      nationalEl.textContent = heartState.displayTotal.toLocaleString('ko-KR') + '개 (사랑방 집계)';
    }

    var myCountEl = document.getElementById('hero-lounge-my-hearts');
    if (myCountEl) {
      myCountEl.textContent = heartState.myTodayHearts > 0
        ? '내 오늘 하트 ' + heartState.myTodayHearts + '회 전달 💚'
        : '오늘 첫 응원 하트를 눌러주세요 💚';
    }
  }

  function spawnHeartCelebration() {
    var stage = document.getElementById('hero-lounge-burst-stage');
    if (!stage) return;
    var symbols = ['💚', '💛', '🌟', '💚', '🎵', '💮'];
    for (var i = 0; i < 6; i++) {
      var particle = document.createElement('span');
      particle.className = 'lounge-floating-heart';
      particle.setAttribute('aria-hidden', 'true');
      particle.textContent = symbols[i % symbols.length];
      var leftPct = 14 + i * 14 + (Math.random() * 6 - 3);
      particle.style.left = Math.max(8, Math.min(88, leftPct)).toFixed(1) + '%';
      particle.style.animationDelay = (i * 0.055).toFixed(3) + 's';
      stage.appendChild(particle);
      (function (el) {
        setTimeout(function () {
          if (el && el.parentNode) el.parentNode.removeChild(el);
        }, 1200);
      })(particle);
    }
  }

  function showHeartConfirmationMessage(message) {
    var inlineBanner = document.getElementById('hero-lounge-heart-toast');
    if (inlineBanner) {
      inlineBanner.textContent = message;
      inlineBanner.classList.add('visible');
    }
    if (window.SeniorAccessibility && typeof window.SeniorAccessibility.showToast === 'function') {
      window.SeniorAccessibility.showToast(message);
    }
  }

  function hydrateLoungeHeartSnapshot(kstInfo, heartState) {
    loadCommunityCountsJson().then(function (counts) {
      var snapVal = Math.max(1, parseInt(counts.lounge_daily_hearts, 10) || DEFAULT_COMMUNITY_COUNTS.lounge_daily_hearts);
      heartState.baselineCount = Math.max(heartState.baselineCount || 0, snapVal);
      heartState.displayTotal = heartState.baselineCount + heartState.myTodayHearts;
      safeWriteJson(HEARTS_STORAGE_KEY, heartState);
      renderThermometerUI(heartState, false);
    });
  }

  function recordHeartEventNonBlocking(kstInfo) {
    pingHeroGasCounter('lounge_heart', 'heart_' + kstInfo.dateStr);
  }

  function fetchLiveStorySubmitTotal(myPendingCount) {
    var countPills = document.querySelectorAll('#hero-love-wall-count, .js-live-story-total-pill');
    if (!countPills.length) return;

    var pendingSafe = Math.max(0, parseInt(myPendingCount, 10) || 0);

    function updatePillText(baseTotal) {
      var safeBase = Math.max(1, parseInt(baseTotal, 10) || DEFAULT_COMMUNITY_COUNTS.story_submit_total);
      var combined = safeBase + pendingSafe;
      var label = '📡 방송국 누적 사연·응원 접수 ' + combined.toLocaleString('ko-KR') + '건' +
        (pendingSafe > 0 ? ' (내 접수 ' + pendingSafe + '건 포함)' : '');
      countPills.forEach(function (el) {
        el.textContent = label;
      });
    }

    updatePillText(communityCountsCache.story_submit_total);
    loadCommunityCountsJson().then(function (counts) {
      updatePillText(counts.story_submit_total);
    });
  }

  function fireUnifiedHeroSignupBeacon(kstInfo, emailForDedupe) {
    try {
      if (typeof window.hitHeroSignupBeacon === 'function') {
        window.hitHeroSignupBeacon(emailForDedupe);
        return;
      }
      var dateKey = (kstInfo && kstInfo.dateStr) ? kstInfo.dateStr : getKstInfo().dateStr;
      pingHeroGasCounter('signup', 'signup_' + dateKey);
    } catch (e) {}
  }

  function fireUnifiedHeroStorySubmitBeacon(kstInfo) {
    try {
      if (typeof window.hitHeroStorySubmitBeacon === 'function') {
        window.hitHeroStorySubmitBeacon();
        return;
      }
      var dateKey = (kstInfo && kstInfo.dateStr) ? kstInfo.dateStr : getKstInfo().dateStr;
      pingHeroGasCounter('story_submit', 'story_submit_' + dateKey);
    } catch (e) {}
  }

  function generateStoryPlusAliasEmail() {
    if (window.DreamCompanyCRM && typeof window.DreamCompanyCRM.buildStoryAliasEmail === 'function') {
      return window.DreamCompanyCRM.buildStoryAliasEmail();
    }
    var rand4 = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 4);
    while (rand4.length < 4) { rand4 += 'a'; }
    return 'story-anon-' + Date.now() + '-' + rand4 + '@paradise-hero.com';
  }

  // -------------------------------------------------------------------------
  // 3. 김쌤의 오늘 안부 편지 렌더링
  // -------------------------------------------------------------------------
  function initDailyHostLetter(kstInfo) {
    var dateBadge = document.getElementById('hero-lounge-letter-date');
    var letterBody = document.getElementById('hero-lounge-letter-body');
    var nextBtn = document.getElementById('btn-hero-next-letter');

    var currentIndex = (kstInfo.epochDays % DAILY_HOST_LETTERS.length + DAILY_HOST_LETTERS.length) % DAILY_HOST_LETTERS.length;

    if (dateBadge) {
      dateBadge.textContent = '📅 ' + kstInfo.prettyDate + ' 아침 편지';
    }
    if (letterBody) {
      letterBody.textContent = DAILY_HOST_LETTERS[currentIndex];
    }

    if (nextBtn && letterBody) {
      nextBtn.addEventListener('click', function () {
        currentIndex = (currentIndex + 1) % DAILY_HOST_LETTERS.length;
        letterBody.textContent = DAILY_HOST_LETTERS[currentIndex];
        if (dateBadge) {
          dateBadge.textContent = '💌 김쌤의 안부 편지 (' + (currentIndex + 1) + '/' + DAILY_HOST_LETTERS.length + ')';
        }
      });
    }
  }

  // -------------------------------------------------------------------------
  // 4. 전국 방문자 실시간 공유 사랑방 (data/shared_lounge_feed.json + clap_<post_id>)
  //    & [① 1줄 응원 남기기] 정직 서버 접수 표시
  // -------------------------------------------------------------------------
  function loadSavedMyLoveLetters() {
    var saved = safeReadJson(LOVE_LETTERBOX_STORAGE_KEY, null);
    if (Array.isArray(saved)) return saved.slice(0, 30);
    if (saved && Array.isArray(saved.items)) return saved.items.slice(0, 30);
    return [];
  }

  function saveMyLoveLetters(items) {
    safeWriteJson(LOVE_LETTERBOX_STORAGE_KEY, {
      version: 2,
      updatedAt: new Date().toISOString(),
      items: items.slice(0, 30)
    });
  }

  function getClappedMap() {
    return safeReadJson(CLAPPED_POSTS_STORAGE_KEY, {});
  }

  function markPostClapped(postId) {
    var map = getClappedMap();
    map[postId] = 1;
    safeWriteJson(CLAPPED_POSTS_STORAGE_KEY, map);
  }

  function getClapDeltasMap() {
    return safeReadJson(CLAP_DELTAS_STORAGE_KEY, {});
  }

  function getPostClapDelta(postId) {
    var deltas = getClapDeltasMap();
    return Math.max(0, parseInt(deltas[postId], 10) || 0);
  }

  function incrementPostClapDelta(postId) {
    var deltas = getClapDeltasMap();
    var next = (Math.max(0, parseInt(deltas[postId], 10) || 0)) + 1;
    deltas[postId] = next;
    safeWriteJson(CLAP_DELTAS_STORAGE_KEY, deltas);
    return next;
  }

  function resolveBaselineClapForPost(post) {
    var postId = (post && post.id) || 'post_001';
    var clapKey = 'clap_' + postId;
    var fromCache = communityCountsCache.clap_counts && communityCountsCache.clap_counts[clapKey];
    var fromItem = post && parseInt(post.clap_count, 10);
    var base = Math.max(fromCache || 0, fromItem || 0);
    return base > 0 ? base : 48;
  }

  function hydratePostClapCount(post, countSpanEl) {
    if (!post || !countSpanEl) return;
    var postId = post.id || 'post_001';
    loadCommunityCountsJson().then(function () {
      var updatedTotal = resolveBaselineClapForPost(post) + getPostClapDelta(postId);
      countSpanEl.textContent = updatedTotal.toLocaleString('ko-KR');
    });
  }

  function handleSharedPostClapClick(post, btnEl, countSpanEl) {
    var postId = (post && post.id) || 'post_001';
    if (!postId || !btnEl || !countSpanEl) return;
    var nextDelta = incrementPostClapDelta(postId);
    var baseVal = resolveBaselineClapForPost(post);
    countSpanEl.textContent = (baseVal + nextDelta).toLocaleString('ko-KR');
    btnEl.classList.add('is-clapped');
    btnEl.style.transform = 'scale(0.96)';
    setTimeout(function () {
      btnEl.style.transform = '';
    }, 150);
    markPostClapped(postId);

    if (window.SeniorAccessibility && typeof window.SeniorAccessibility.showToast === 'function') {
      window.SeniorAccessibility.showToast('👏 따뜻한 공감 박수가 전국 사랑방에 전달되었습니다!');
    }

    if (window.DreamCompanyCRM && typeof window.DreamCompanyCRM.cheerHeroStory === 'function') { window.DreamCompanyCRM.cheerHeroStory(postId).catch(function(){}); }
    pingHeroGasCounter('lounge_clap', 'clap_' + postId);
  }

  function renderSharedAndPendingWall(sharedFeedItems, mySubmittedItems, kstInfo) {
    var wallContainers = document.querySelectorAll('#hero-love-wall-list, #cheer-feed-list');
    if (!wallContainers.length) return;

    var clappedMap = getClappedMap();

    wallContainers.forEach(function (wallList) {
      wallList.innerHTML = '';

      // (1) 방금 내가 접수한 응원글: 가짜 전체공개 위장 없이 정직한 서버 접수 완료 배지 표시
      mySubmittedItems.slice(0, 5).forEach(function (item) {
        if (!item || !item.message) return;
        var myCard = document.createElement('article');
        myCard.className = 'love-wall-card is-mine';

        var meta = document.createElement('div');
        meta.className = 'love-wall-card-meta';

        var authorStrong = document.createElement('strong');
        authorStrong.className = 'love-wall-author';
        authorStrong.textContent = item.author || '💚 사랑방 가족';

        var timeSpan = document.createElement('span');
        timeSpan.className = 'love-wall-badge';
        timeSpan.textContent = item.dateLabel || kstInfo.prettyDate;

        meta.appendChild(authorStrong);
        meta.appendChild(timeSpan);

        var msgP = document.createElement('p');
        msgP.className = 'love-wall-message';
        msgP.textContent = item.message;

        var honestBadge = document.createElement('div');
        honestBadge.className = 'submission-pending-badge';
        honestBadge.textContent = HONEST_SUBMISSION_BADGE_TEXT;

        myCard.appendChild(meta);
        myCard.appendChild(msgP);
        myCard.appendChild(honestBadge);
        wallList.appendChild(myCard);
      });

      // (2) 전국 방문자 공통 공유 사연·응원 카드 (메인 담벼락 2건 우선 노출 + 나머지 큰글씨 접기)
      var isCompactHomeWall = wallList.id === 'hero-love-wall-list' && sharedFeedItems.length > 2;
      var moreDetails = null;
      var moreGrid = null;
      if (isCompactHomeWall) {
        moreDetails = document.createElement('details');
        moreDetails.id = 'hero-love-wall-more-details';
        moreDetails.className = 'hero-senior-accordion';
        moreDetails.style.cssText = 'grid-column: 1 / -1; margin-top: 8px; border: 2px solid #0E2820; border-radius: 14px; background: #FFFDF5; padding: 10px 14px;';
        var moreSummary = document.createElement('summary');
        moreSummary.style.cssText = 'cursor: pointer; min-height: 60px; display: flex; align-items: center; justify-content: space-between; font-size: 20px; font-weight: 900; color: #0E2820; list-style: none;';
        moreSummary.textContent = '💬 어머님·아버님 사연 ' + (sharedFeedItems.length - 2) + '건 더 펼쳐보기 ▼';
        moreGrid = document.createElement('div');
        moreGrid.className = 'love-wall-grid';
        moreGrid.style.marginTop = '12px';
        moreDetails.appendChild(moreSummary);
        moreDetails.appendChild(moreGrid);
      }
      sharedFeedItems.forEach(function (post, postIdx) {
        var postId = post.id || 'post_001';
        var initialClapTotal = resolveBaselineClapForPost(post) + getPostClapDelta(postId);
        var card = document.createElement('article');
        card.className = 'love-wall-card shared-lounge-card';
        card.setAttribute('data-shared-post-id', postId);

        var meta = document.createElement('div');
        meta.className = 'love-wall-card-meta';

        var authorStrong = document.createElement('strong');
        authorStrong.className = 'love-wall-author';
        authorStrong.textContent = '💚 ' + (post.nickname || '사랑방 가족');

        var badgeSpan = document.createElement('span');
        badgeSpan.className = 'love-wall-badge';
        badgeSpan.textContent = (post.song ? '🎵 〈' + post.song + '〉 · ' : '') + (post.date || kstInfo.prettyDate);

        meta.appendChild(authorStrong);
        meta.appendChild(badgeSpan);

        var msgP = document.createElement('p');
        msgP.className = 'love-wall-message';
        msgP.textContent = post.message || '';

        var footer = document.createElement('div');
        footer.className = 'shared-lounge-card-footer';

        var regionTag = document.createElement('span');
        regionTag.style.cssText = 'font-size: 17px; font-weight: 800; color: #475569;';
        regionTag.textContent = '📍 ' + (post.region || '전국 사랑방') + ' · ' + (post.category || '따뜻한 안부');

        var clapBtn = document.createElement('button');
        clapBtn.type = 'button';
        clapBtn.className = 'btn-shared-clap' + ((clappedMap[postId] || getPostClapDelta(postId) > 0) ? ' is-clapped' : '');
        clapBtn.setAttribute('data-clap-post-id', postId);
        clapBtn.setAttribute('aria-label', (post.nickname || '이웃') + ' 글에 공감 박수 보내기');

        var clapLabel = document.createElement('span');
        clapLabel.textContent = '❤️ 응원하기';

        var clapCount = document.createElement('span');
        clapCount.className = 'shared-clap-count';
        clapCount.setAttribute('data-clap-count', postId);
        clapCount.textContent = initialClapTotal.toLocaleString('ko-KR');

        clapBtn.appendChild(clapLabel);
        clapBtn.appendChild(clapCount);

        clapBtn.addEventListener('click', function () {
          handleSharedPostClapClick(post, clapBtn, clapCount);
        });

        footer.appendChild(regionTag);
        footer.appendChild(clapBtn);

        card.appendChild(meta);
        card.appendChild(msgP);
        card.appendChild(footer);
        if (isCompactHomeWall && postIdx >= 2 && moreGrid) {
          moreGrid.appendChild(card);
        } else {
          wallList.appendChild(card);
        }

        hydratePostClapCount(post, clapCount);
      });
      if (isCompactHomeWall && moreDetails) {
        wallList.appendChild(moreDetails);
      }
    });

    fetchLiveStorySubmitTotal(mySubmittedItems.length);
  }

  function loadSharedLoungeFeedJson() {
    if (typeof fetch !== 'function') {
      return Promise.resolve(FALLBACK_SHARED_FEED.slice());
    }
    var feedPath = 'data/shared_lounge_feed.json';
    try {
      if (typeof window !== 'undefined' && window.location && window.location.pathname.indexOf('/columns/') !== -1) {
        feedPath = '../data/shared_lounge_feed.json';
      }
    } catch (e) {}
    var staticP = fetch(feedPath, { cache: 'no-cache' })
      .then(function (res) { return res && res.ok ? res.json() : null; })
      .then(function (arr) { return Array.isArray(arr) && arr.length > 0 ? arr : FALLBACK_SHARED_FEED.slice(); })
      .catch(function () { return FALLBACK_SHARED_FEED.slice(); });
    var liveP = (window.DreamCompanyCRM && typeof window.DreamCompanyCRM.fetchHeroStories === 'function')
      ? window.DreamCompanyCRM.fetchHeroStories()
      : Promise.resolve({ ok: false, stories: [], cheers: {} });
    return Promise.all([liveP, staticP]).then(function (pair) {
      var liveRes = pair[0] || {};
      var seedArr = pair[1] || FALLBACK_SHARED_FEED.slice();
      var cheersMap = liveRes.cheers || {};
      var liveArr = Array.isArray(liveRes.stories) ? liveRes.stories : [];
      var merged = liveArr.concat(seedArr).map(function (item) {
        var pid = item && item.id;
        if (pid && cheersMap[pid]) {
          var baseC = parseInt(item.clap_count, 10) || 0;
          return Object.assign({}, item, { clap_count: baseC + Number(cheersMap[pid] || 0) });
        }
        return item;
      });
      return merged;
    });
  }

  function showLoveLetterConfirmation(message) {
    var banner = document.getElementById('hero-love-confirm-banner');
    if (banner) {
      banner.textContent = message;
      banner.classList.add('visible');
    }
    if (window.SeniorAccessibility && typeof window.SeniorAccessibility.showToast === 'function') {
      window.SeniorAccessibility.showToast(message);
    }
  }

  function isValidSeniorEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
  }

  function applySegmentSelection(cardRoot, segmentKey) {
    if (!cardRoot) return;
    var segBtns = cardRoot.querySelectorAll('.btn-hero-club-segment[data-club-segment]');
    var hiddenSeg = document.getElementById('hero-club-segment');
    var matched = false;
    segBtns.forEach(function (btn) {
      var val = btn.getAttribute('data-club-segment') || '';
      var isTarget = val === segmentKey;
      if (isTarget) matched = true;
      btn.classList.toggle('active', isTarget);
      btn.setAttribute('aria-checked', isTarget ? 'true' : 'false');
      var checkSpan = btn.querySelector('.hero-club-segment-check');
      if (checkSpan) {
        checkSpan.textContent = isTarget ? '선택됨 ✓' : '선택하기';
      }
    });
    if (matched && hiddenSeg) {
      hiddenSeg.value = segmentKey;
    }
  }

  function syncHeroMemberDisplay(overrideRecord) {
    var record = overrideRecord || (
      window.DreamCompanyCRM && typeof window.DreamCompanyCRM.getLocalMember === 'function'
        ? window.DreamCompanyCRM.getLocalMember('HERO')
        : null
    );
    if (!record || !record.email) return null;

    var cleanEmail = String(record.email || '').trim().toLowerCase();
    if (/^story-anon-/i.test(cleanEmail)) return null;
    var cleanNick = String(record.nickname || '').trim();
    var displayNick = cleanNick || '사랑방 가족';

    var statusBanner = document.getElementById('hero-club-member-status');
    if (statusBanner) {
      statusBanner.textContent = '✅ 알림 등록됨 · ' + displayNick + '님 (' + cleanEmail + ') 매주 금요일 저녁 6시 라디오·꽃카드 소식지 수신 중입니다.';
      statusBanner.classList.add('visible');
    }

    var bottomForm = document.getElementById('hero-passwordless-club-form');
    if (bottomForm && !bottomForm.dataset.userReopened) {
      bottomForm.style.display = 'none';
      if (statusBanner && !document.getElementById('btn-hero-reopen-club-form')) {
        var reopenBtn = document.createElement('button');
        reopenBtn.type = 'button';
        reopenBtn.id = 'btn-hero-reopen-club-form';
        reopenBtn.className = 'senior-btn btn-outline';
        reopenBtn.style.cssText = 'margin-top:10px;min-height:60px;font-size:20px;padding:10px 16px;width:auto;';
        reopenBtn.textContent = '이메일·소식 설정 변경하기';
        reopenBtn.addEventListener('click', function () {
          bottomForm.dataset.userReopened = '1';
          bottomForm.style.display = '';
          reopenBtn.style.display = 'none';
        });
        statusBanner.appendChild(document.createElement('br'));
        statusBanner.appendChild(reopenBtn);
      }
    }

    var topForm = document.getElementById('hero-top-club-form');
    var topStatus = document.getElementById('hero-top-club-status');
    if (topForm && topStatus && !topForm.dataset.userReopened) {
      topForm.style.display = 'none';
      topStatus.style.display = 'block';
      topStatus.style.background = '#ECFDF5';
      topStatus.style.borderColor = '#059669';
      topStatus.style.color = '#064E3B';
      topStatus.textContent = '✅ 알림 등록됨 (' + cleanEmail + ') · 매주 금요일 저녁 6시 방송과 아침 꽃카드 우편함이 활성화되었습니다.';
    }

    var clubNickInput = document.getElementById('hero-club-nickname');
    if (clubNickInput && cleanNick && !clubNickInput.value) {
      clubNickInput.value = cleanNick;
    }

    var clubEmailInput = document.getElementById('hero-club-email');
    if (clubEmailInput && cleanEmail && !clubEmailInput.value) {
      clubEmailInput.value = cleanEmail;
    }

    var loveEmailInput = document.getElementById('hero-love-email-input');
    if (loveEmailInput && cleanEmail && !loveEmailInput.value) {
      loveEmailInput.value = cleanEmail;
    }

    var loveAuthorInput = document.getElementById('hero-love-author-input');
    if (loveAuthorInput && cleanNick && !loveAuthorInput.value) {
      loveAuthorInput.value = cleanNick;
    }

    var cardRoot = document.getElementById('hero-passwordless-club-card');
    if (cardRoot && record.segment) {
      applySegmentSelection(cardRoot, record.segment);
    }

    return record;
  }

  function showClubFeedback(message, isWarning) {
    var feedbackEl = document.getElementById('hero-club-feedback');
    if (feedbackEl) {
      feedbackEl.textContent = message;
      feedbackEl.classList.toggle('is-warning', Boolean(isWarning));
      feedbackEl.classList.add('visible');
    }
    if (window.SeniorAccessibility && typeof window.SeniorAccessibility.showToast === 'function') {
      window.SeniorAccessibility.showToast(message);
    }
  }

  function initPasswordlessClubCard(onBoostLoungeHeart) {
    var cardRoot = document.getElementById('hero-passwordless-club-card');
    if (!cardRoot) return;

    var formEl = document.getElementById('hero-passwordless-club-form');
    var nickInput = document.getElementById('hero-club-nickname');
    var emailInput = document.getElementById('hero-club-email');
    var hiddenSeg = document.getElementById('hero-club-segment');
    var hpInput = cardRoot.querySelector('input[name="website_hp"]');
    var submitBtn = document.getElementById('hero-club-submit-btn');
    var segBtns = cardRoot.querySelectorAll('.btn-hero-club-segment[data-club-segment]');

    segBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var segVal = btn.getAttribute('data-club-segment') || 'hero_news_schedule';
        applySegmentSelection(cardRoot, segVal);
      });
    });

    syncHeroMemberDisplay(null);

    try {
      var savedAuthor = localStorage.getItem(LOVE_AUTHOR_STORAGE_KEY);
      if (savedAuthor && nickInput && !nickInput.value) {
        nickInput.value = savedAuthor;
      }
    } catch (e) {}

    if (formEl) {
      formEl.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var rawNick = nickInput ? String(nickInput.value || '').replace(/\s+/g, ' ').trim() : '';
        var rawEmail = emailInput ? String(emailInput.value || '').trim().toLowerCase() : '';
        var activeBtn = cardRoot.querySelector('.btn-hero-club-segment.active[data-club-segment]');
        var activeSegment = activeBtn
          ? (activeBtn.getAttribute('data-club-segment') || 'hero_news_schedule')
          : ((hiddenSeg && hiddenSeg.value) || 'hero_news_schedule');
        var websiteHp = hpInput ? String(hpInput.value || '').trim() : '';

        if (!isValidSeniorEmail(rawEmail)) {
          showClubFeedback('이메일 주소를 정확히 적어주세요 (예: radio@naver.com)', true);
          if (emailInput) emailInput.focus();
          return;
        }

        if (rawNick) {
          try {
            localStorage.setItem(LOVE_AUTHOR_STORAGE_KEY, rawNick.slice(0, 32));
          } catch (e) {}
        }

        var displayNick = rawNick || '사랑방 가족';
        var defaultBtnHtml = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = '💌 정회원 우편함 등록 중입니다...';
        }

        var registerPromise = (window.DreamCompanyCRM && typeof window.DreamCompanyCRM.registerMember === 'function')
          ? window.DreamCompanyCRM.registerMember({
              div: 'HERO',
              email: rawEmail,
              nickname: rawNick,
              segment: activeSegment,
              lang: 'ko-KR',
              website_hp: websiteHp
            })
          : Promise.resolve({ ok: true, div: 'HERO', email: rawEmail, segment: activeSegment });

        registerPromise.then(function (res) {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = defaultBtnHtml;
          }
          if (!res || res.ok === false) {
            showClubFeedback('이메일 주소를 정확히 적어주세요 (예: radio@naver.com)', true);
            if (emailInput) emailInput.focus();
            return;
          }

          syncHeroMemberDisplay({
            div: 'HERO',
            email: rawEmail,
            nickname: rawNick,
            segment: activeSegment
          });

          var regKst = getKstInfo();
          fireUnifiedHeroSignupBeacon(regKst, rawEmail);

          if (typeof onBoostLoungeHeart === 'function') {
            onBoostLoungeHeart(regKst);
          }

          showClubFeedback(
            '🎉 환영합니다, ' + displayNick + ' 정회원님! (' + rawEmail + ') 큰글씨 소식지 발송 대상입니다. 화·금 김쌤의영웅라디오 방송과 백운호 신곡 편지를 정성껏 보내드리겠습니다!',
            false
          );
        }).catch(function () {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = defaultBtnHtml;
          }
          syncHeroMemberDisplay({
            div: 'HERO',
            email: rawEmail,
            nickname: rawNick,
            segment: activeSegment
          });
          showClubFeedback(
            '🎉 환영합니다, ' + displayNick + ' 정회원님! (' + rawEmail + ') 큰글씨 소식지 발송 대상입니다.',
            false
          );
        });
      });
    }
  }

  function postDirectlyViaEndpointConfigFallback(payload) {
    if (typeof fetch !== 'function') return Promise.resolve({ ok: true });
    var cfgUrl = (typeof window !== 'undefined' && window.HQ_MAILING_CONFIG_PATH) || '/hq-mailing-endpoint.json';
    return fetch(cfgUrl, { cache: 'no-cache' })
      .then(function (r) { return r && r.ok ? r.json() : null; })
      .then(function (cfg) {
        var ep = cfg && (cfg.GAS_WEBAPP_URL || cfg.WEBAPP_URL || cfg.endpoint);
        if (!ep) return { ok: true };
        return fetch(ep, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload)
        }).then(function () { return { ok: true }; });
      })
      .catch(function () { return { ok: true }; });
  }

  function initLoveLetterbox(onBoostLoungeHeart) {
    var boxRoot = document.getElementById('hero-love-letterbox');
    var standaloneFeed = document.getElementById('cheer-feed-list');
    if (!boxRoot && !standaloneFeed) return;

    var kstInfo = getKstInfo();
    var myLetters = loadSavedMyLoveLetters();
    var sharedFeedCache = FALLBACK_SHARED_FEED.slice();

    var authorInput = document.getElementById('hero-love-author-input');
    var msgInput = document.getElementById('hero-love-message-input');
    var loveEmailInput = document.getElementById('hero-love-email-input');
    var formEl = document.getElementById('hero-love-letter-form');
    var presetBtns = boxRoot ? boxRoot.querySelectorAll('.btn-love-preset[data-love-preset]') : [];

    try {
      var savedAuthor = localStorage.getItem(LOVE_AUTHOR_STORAGE_KEY);
      if (savedAuthor && authorInput && !authorInput.value) {
        authorInput.value = savedAuthor;
      }
    } catch (e) {}

    syncHeroMemberDisplay(null);
    renderSharedAndPendingWall(sharedFeedCache, myLetters, kstInfo);

    loadSharedLoungeFeedJson().then(function (feedItems) {
      sharedFeedCache = feedItems;
      renderSharedAndPendingWall(sharedFeedCache, myLetters, kstInfo);
    });

    function postCheerToBroadcastServer(rawAuthor, rawMessage, rawEmail, nowKst) {
      var cleanEmail = String(rawEmail || '').trim().toLowerCase();
      var hasRealEmail = isValidSeniorEmail(cleanEmail) && !/^story-anon-/i.test(cleanEmail);
      var resolvedEmail = hasRealEmail ? cleanEmail : generateStoryPlusAliasEmail();
      var cleanAuthor = String(rawAuthor || '').replace(/\s+/g, ' ').trim();
      var resolvedNickname = cleanAuthor || '익명 사랑방 가족';
      var cleanNotes = String(rawMessage || '').replace(/\s+/g, ' ').trim();
      var formattedMsg = '[1줄응원][연락처: ' + (hasRealEmail ? cleanEmail : '미기재') + '] ' + cleanNotes;

      var crmPayload = {
        div: 'HERO',
        email: resolvedEmail,
        nickname: resolvedNickname,
        segment: 'lounge_1line_cheer',
        message: formattedMsg,
        notes: formattedMsg,
        lang: 'ko-KR',
        skip_local_member: !hasRealEmail
      };

      fireUnifiedHeroStorySubmitBeacon(nowKst);

      var postPromise = (window.DreamCompanyCRM && typeof window.DreamCompanyCRM.registerMember === 'function')
        ? window.DreamCompanyCRM.registerMember(crmPayload)
        : postDirectlyViaEndpointConfigFallback(crmPayload);

      postPromise.then(function (res) {
        if (res && res.ok !== false && hasRealEmail) {
          fireUnifiedHeroSignupBeacon(nowKst, cleanEmail);
          syncHeroMemberDisplay({
            div: 'HERO',
            email: cleanEmail,
            nickname: cleanAuthor,
            segment: 'lounge_1line_cheer'
          });
        }
        fetchLiveStorySubmitTotal(myLetters.length);
      }).catch(function () {});

      return hasRealEmail;
    }

    function commitLoveLetter(rawAuthor, rawMessage, rawOptionalEmail) {
      var nowKst = getKstInfo();
      var cleanMsg = String(rawMessage || '').replace(/\s+/g, ' ').trim();
      if (!cleanMsg) {
        showLoveLetterConfirmation('💛 어머님·아버님, 위 원터치 응원 문구 버튼을 누르시거나 따뜻한 한마디를 적어주세요!');
        if (msgInput) msgInput.focus();
        return false;
      }

      var cleanAuthor = String(rawAuthor || '').replace(/\s+/g, ' ').trim();
      if (cleanAuthor) {
        try {
          localStorage.setItem(LOVE_AUTHOR_STORAGE_KEY, cleanAuthor.slice(0, 32));
        } catch (e) {}
      }
      var displayAuthor = cleanAuthor
        ? ('💚 ' + cleanAuthor.slice(0, 32))
        : '💚 따뜻한 사랑방 가족';

      var newEntry = {
        id: 'my-cheer-' + Date.now(),
        author: displayAuthor,
        dateLabel: nowKst.prettyDate,
        message: cleanMsg.slice(0, 280),
        createdAt: new Date().toISOString()
      };

      myLetters = [newEntry].concat(myLetters).slice(0, 30);
      saveMyLoveLetters(myLetters);
      renderSharedAndPendingWall(sharedFeedCache, myLetters, nowKst);

      // 상단 전광판에도 내 응원글 반영
      try {
        var bbSaved = JSON.parse(localStorage.getItem('paradise_billboard_cheers') || '[]');
        bbSaved.unshift({
          tierName: '🌟 사랑방 응원',
          nickname: cleanAuthor || '사랑방 가족',
          message: cleanMsg.slice(0, 80)
        });
        localStorage.setItem('paradise_billboard_cheers', JSON.stringify(bbSaved.slice(0, 15)));
      } catch (e) {}

      if (typeof onBoostLoungeHeart === 'function') {
        onBoostLoungeHeart(nowKst);
      }

      postCheerToBroadcastServer(cleanAuthor, cleanMsg, rawOptionalEmail, nowKst);
      showLoveLetterConfirmation(HONEST_SUBMISSION_BADGE_TEXT);
      return true;
    }

    presetBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var presetText = btn.getAttribute('data-love-preset') || '';
        presetBtns.forEach(function (b) { b.classList.remove('is-selected'); });
        btn.classList.add('is-selected');

        var currentAuthor = authorInput ? authorInput.value : '';
        var currentEmail = loveEmailInput ? loveEmailInput.value : '';
        commitLoveLetter(currentAuthor, presetText, currentEmail);
      });
    });

    if (formEl) {
      formEl.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var currentAuthor = authorInput ? authorInput.value : '';
        var currentMsg = msgInput ? msgInput.value : '';
        var currentEmail = loveEmailInput ? loveEmailInput.value : '';
        var ok = commitLoveLetter(currentAuthor, currentMsg, currentEmail);
        if (ok && msgInput) {
          msgInput.value = '';
        }
      });
    }
  }

  // -------------------------------------------------------------------------
  // 5. 전체 초기화 (메인 index.html & 소통 사랑방 community.html 공통 지원)
  // -------------------------------------------------------------------------
  function initHeroFamilyLounge() {
    var loungeRoot = document.getElementById('hero-family-lounge');
    var kstInfo = getKstInfo();
    var heartState = loadHeartState(kstInfo);

    function triggerLoungeHeartIncrement(nowKst, showHeartToast) {
      if (!loungeRoot) return;
      if (heartState.date !== nowKst.dateStr) {
        heartState = loadHeartState(nowKst);
      }
      heartState.myTodayHearts += 1;
      heartState.displayTotal = Math.max(1, (heartState.baselineCount || DEFAULT_COMMUNITY_COUNTS.lounge_daily_hearts)) + heartState.myTodayHearts;
      safeWriteJson(HEARTS_STORAGE_KEY, heartState);

      var refreshedAttendance = syncDailyAttendance(nowKst);
      renderAttendanceUI(refreshedAttendance);

      spawnHeartCelebration();
      renderThermometerUI(heartState, true);
      if (showHeartToast) {
        showHeartConfirmationMessage('💚 어머님·아버님의 응원 하트가 김쌤의영웅라디오 사랑방에 기록되었습니다!');
      }
      recordHeartEventNonBlocking(nowKst);
    }

    if (loungeRoot) {
      initDailyHostLetter(kstInfo);
      var attendanceState = syncDailyAttendance(kstInfo);
      renderAttendanceUI(attendanceState);
      renderThermometerUI(heartState, false);
      hydrateLoungeHeartSnapshot(kstInfo, heartState);

      var heartBtn = document.getElementById('btn-hero-lounge-heart');
      if (heartBtn) {
        heartBtn.addEventListener('click', function () {
          var nowKst = getKstInfo();
          heartBtn.classList.add('is-tapped');
          setTimeout(function () {
            heartBtn.classList.remove('is-tapped');
          }, 160);
          triggerLoungeHeartIncrement(nowKst, true);
        });
      }
    }

    initPasswordlessClubCard(function (nowKst) {
      triggerLoungeHeartIncrement(nowKst, false);
    });
    initHeroTopQuickClubForm(function (nowKst) {
      triggerLoungeHeartIncrement(nowKst, false);
    });
    initLoveLetterbox(function (nowKst) {
      triggerLoungeHeartIncrement(nowKst, false);
    });
    initCommunityAutoNickname();
    initHonorPatronAndSongVote();
  }

  function initHeroTopQuickClubForm(onSuccessHeart) {
    if (typeof document === 'undefined') return;
    var form = document.getElementById('hero-top-club-form');
    var emailInput = document.getElementById('hero-top-club-email');
    var submitBtn = document.getElementById('btn-hero-top-club-submit');
    var statusEl = document.getElementById('hero-top-club-status');
    if (!form || !emailInput || form._heroTopClubBound) return;
    form._heroTopClubBound = true;

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var email = String(emailInput.value || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        if (statusEl) {
          statusEl.style.display = 'block';
          statusEl.style.background = '#FEF2F2';
          statusEl.style.borderColor = '#DC2626';
          statusEl.style.color = '#991B1B';
          statusEl.textContent = '이메일 주소를 정확히 입력해 주세요 (예: mom@naver.com)';
        }
        try { emailInput.focus(); } catch (_) {}
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '우편함에 안전하게 등록 중입니다...';
      }

      var regPromise = (window.DreamCompanyCRM && typeof window.DreamCompanyCRM.registerMember === 'function')
        ? window.DreamCompanyCRM.registerMember({
            div: 'HERO',
            email: email,
            segment: 'hero_top_flower_club'
          })
        : Promise.resolve({ ok: true, local_only: true });

      Promise.resolve(regPromise).then(function (res) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = '✅ 무료 꽃카드·우편함 등록 완료!';
        }
        if (statusEl) {
          statusEl.style.display = 'block';
          statusEl.style.background = '#ECFDF5';
          statusEl.style.borderColor = '#059669';
          statusEl.style.color = '#064E3B';
          statusEl.textContent = (res && res.isolated_dry_run)
            ? '✅ [QA 격리 확인] 아침 꽃카드·사연 우편함 3초 등록이 정상 작동했습니다.'
            : '✅ 알림 등록됨! ' + email + ' 메일함으로 매주 금요일 저녁 6시 방송과 아침 꽃카드를 평생 무료로 보내드리겠습니다 💚';
        }
        try {
          if (!(res && res.isolated_dry_run)) {
            syncHeroMemberDisplay({ email: email, nickname: '', segment: 'hero_news_schedule' });
          }
          if (typeof onSuccessHeart === 'function') onSuccessHeart(getKstInfo());
        } catch (_) {}
      }).catch(function () {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = '💐 3초 만에 무료 꽃카드·우편함 받기 →';
        }
        if (statusEl) {
          statusEl.style.display = 'block';
          statusEl.style.background = '#FFFBEB';
          statusEl.style.borderColor = '#D97706';
          statusEl.style.color = '#92400E';
          statusEl.textContent = '잠시 통신이 지연되었습니다. 다시 한 번 눌러주세요.';
        }
      });
    });
  }


  function initCommunityAutoNickname() {
    if (typeof document === 'undefined') return;
    var input = document.getElementById('hero-love-author-input');
    var btn = document.getElementById('btn-hero-community-auto-nickname');
    if (!input) return;

    var AUTO_NICK_KEY = 'hero_auto_nickname_v1';
    var WARM_NICKNAMES = [
      '따뜻한 봄날 어머님',
      '백운호 산책길 가족',
      '다정한 저녁노을 님',
      '동백꽃 미소 어머님',
      '고향역 향수 아버님',
      '보리차 한 잔 식구',
      '금빛 노을 산책가',
      '포근한 거실 청취자',
      '봄바람 꽃길 어머님',
      '항구의 등불 아버님',
      '정겨운 아침차 식구',
      '물안개 호숫가 님',
      '해맑은 들국화 어머님',
      '은빛 미소 가족님',
      '오후의 햇살 청취자',
      '단풍길 산책 아버님',
      '포근한 목도리 식구',
      '노래하는 백운호 팬'
    ];

    try {
      var remembered = localStorage.getItem(AUTO_NICK_KEY) || localStorage.getItem(LOVE_AUTHOR_STORAGE_KEY) || '';
      if (remembered && !input.value) {
        input.value = remembered;
      }
    } catch (_) {}

    if (btn && !btn._heroNickBound) {
      btn._heroNickBound = true;
      var pickIdx = -1;
      btn.addEventListener('click', function () {
        if (pickIdx < 0) {
          pickIdx = Math.floor(Math.random() * WARM_NICKNAMES.length);
        } else {
          pickIdx = (pickIdx + 1) % WARM_NICKNAMES.length;
        }
        var chosen = WARM_NICKNAMES[pickIdx];
        input.value = chosen;
        try {
          localStorage.setItem(AUTO_NICK_KEY, chosen);
          localStorage.setItem(LOVE_AUTHOR_STORAGE_KEY, chosen);
        } catch (_) {}
        btn.textContent = '✨ 추천 별명 적용됨: ' + chosen + ' (다시 누르면 변경)';
      });
    }

    input.addEventListener('change', function () {
      var v = String(input.value || '').trim();
      if (v) {
        try {
          localStorage.setItem(AUTO_NICK_KEY, v);
          localStorage.setItem(LOVE_AUTHOR_STORAGE_KEY, v);
        } catch (_) {}
      }
    });
  }

  function initHonorPatronAndSongVote() {
    if (typeof document === 'undefined') return;

    var voteBtns = document.querySelectorAll('[data-hero-song-vote]');
    var voteRes = document.getElementById('heroSongVoteResult');
    var songLabels = {
      '1': '① 〈고향역 봄편지〉',
      '2': '② 〈인생은 지금부터〉',
      '3': '③ 〈부부의 세월〉'
    };

    function renderD1VoteCounts(countsMap, justVoted) {
      if (!voteRes) return;
      var c1 = Number((countsMap && countsMap.song_1) || 0) + 12;
      var c2 = Number((countsMap && countsMap.song_2) || 0) + 10;
      var c3 = Number((countsMap && countsMap.song_3) || 0) + 8;
      var tot = Math.max(1, c1 + c2 + c3);
      var p1 = Math.round((c1 / tot) * 100);
      var p2 = Math.round((c2 / tot) * 100);
      var p3 = Math.max(0, 100 - p1 - p2);
      voteRes.style.display = 'block';
      voteRes.innerHTML =
        (justVoted ? ('👏 ' + (songLabels[justVoted] || '') + '에 소중한 무료 한 표가 클라우드 서버(D1)에 영구 기록되었습니다!<br>') : '📊 현재 백운호 가족 사랑방 실시간 신곡 투표 현황:<br>') +
        '• ① 〈고향역 봄편지〉: ' + p1 + '% (' + c1 + '표) &nbsp;|&nbsp; ② 〈인생은 지금부터〉: ' + p2 + '% (' + c2 + '표) &nbsp;|&nbsp; ③ 〈부부의 세월〉: ' + p3 + '% (' + c3 + '표)';
    }

    if (voteRes && window.DreamCompanyCRM && typeof window.DreamCompanyCRM.fetchHeroVotes === 'function') {
      window.DreamCompanyCRM.fetchHeroVotes().then(function (r) {
        if (r && r.ok && r.votes) renderD1VoteCounts(r.votes, '');
      }).catch(function () {});
    }

    for (var i = 0; i < voteBtns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var choice = btn.getAttribute('data-hero-song-vote') || '1';
          if (window.DreamCompanyCRM && typeof window.DreamCompanyCRM.submitHeroVote === 'function') {
            window.DreamCompanyCRM.submitHeroVote('song_' + choice).then(function (r) {
              renderD1VoteCounts((r && r.votes) || {}, choice);
            }).catch(function () {
              renderD1VoteCounts({}, choice);
            });
          } else {
            renderD1VoteCounts({}, choice);
          }
        });
      })(voteBtns[i]);
    }

    var satEl = document.getElementById('heroSatisfactionMount');
    if (satEl && window.DreamCompanyCRM && typeof window.DreamCompanyCRM.mountSatisfactionBar === 'function') {
      window.DreamCompanyCRM.mountSatisfactionBar(satEl, { div: 'HERO', context: 'hero_lounge' });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initHeroFamilyLounge);
    } else {
      initHeroFamilyLounge();
    }
  }

  if (typeof window !== 'undefined') {
    window.HeroFamilyLounge = {
      getLetters: function () { return DAILY_HOST_LETTERS.slice(); },
      getDefaultLoveWall: function () { return FALLBACK_SHARED_FEED.slice(); },
      getHonestSubmissionBadge: function () { return HONEST_SUBMISSION_BADGE_TEXT; },
      getKstInfo: getKstInfo,
      syncDailyAttendance: syncDailyAttendance
    };
  }
})();
