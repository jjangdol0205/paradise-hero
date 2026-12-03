/* Paradise Hero — Strict-CSP Columns & Story Runtime (v20261203dr) */
(function () {
  'use strict';
  if (typeof window === 'undefined') return;

  function isOwnerExcluded() {
    try {
      var sp = new URLSearchParams(window.location.search || '');
      var ic = sp.get('internal_check');
      var od = sp.get('owner_device');
      var hs = window.location.protocol === 'https:' ? '; Secure' : '';
      if (ic === '0' || od === '0') {
        try { localStorage.removeItem('dc_internal_exclude'); } catch (_) {}
        document.cookie = 'dc_internal_exclude=; Max-Age=0; Path=/; SameSite=Lax' + hs;
        return false;
      }
      if (ic === '1' || od === '1' || sp.get('internal_test') === '1') {
        try { localStorage.setItem('dc_internal_exclude', '1'); } catch (_) {}
        document.cookie = 'dc_internal_exclude=1; Max-Age=31536000; Path=/; SameSite=Lax' + hs;
        return true;
      }
      if (localStorage.getItem('dc_internal_exclude') === '1') return true;
      if (/(?:^|;\s*)dc_internal_exclude=1(?:;|$)/.test(document.cookie || '')) return true;
    } catch (_) {}
    return false;
  }

  function setFontSize(sz, btn) {
    if (!sz) return;
    document.documentElement.style.setProperty('--base-font', sz);
    document.querySelectorAll('.font-btn').forEach(function (b) { b.classList.remove('active'); });
    if (btn) btn.classList.add('active');
    try { localStorage.setItem('hero_col_font_sz', sz); } catch (_) {}
  }

  function stampMorningLetter(btn) {
    var key = 'dc_fandom_letter_streak_hero';
    try {
      var today = new Date().toISOString().slice(0, 10);
      var raw = JSON.parse(localStorage.getItem(key) || '{}');
      if (raw.lastDate !== today) {
        var yest = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        raw.streak = (raw.lastDate === yest) ? ((raw.streak || 0) + 1) : 1;
        raw.lastDate = today;
        localStorage.setItem(key, JSON.stringify(raw));
        if (typeof window.hitHeroBeacon === 'function' && !navigator.webdriver && !isOwnerExcluded()) {
          window.hitHeroBeacon('fandom_stamp_hero');
        }
      }
      if (btn) {
        btn.textContent = '🌺 오늘 사랑방 출석 완료! 연속 동행 기록: ' + (raw.streak || 1) + ' 일째';
      }
    } catch (_) {}
  }

  function shareCurrentPage(btn, mode) {
    var url = window.location.href;
    var msg = btn.getAttribute('data-share-msg') || (document.title + '\n' + url);
    if (mode !== 'copy' && navigator.share) {
      navigator.share({ title: document.title, text: msg, url: url }).catch(function () {});
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg).then(function () {
        var toast = document.getElementById('share-toast');
        if (toast) {
          toast.style.display = 'block';
        } else {
          var orig = btn.getAttribute('data-orig') || btn.textContent;
          btn.setAttribute('data-orig', orig);
          btn.textContent = '✅ 주소가 복사되었습니다!';
          setTimeout(function () { btn.textContent = orig; }, 2200);
        }
      }).catch(function () {});
    }
  }

  function bindAll() {
    // 1. Font size buttons
    document.querySelectorAll('.font-btn[data-font-size]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setFontSize(btn.getAttribute('data-font-size'), btn);
      });
    });

    // 2. Attendance stamp button
    var stampBtn = document.getElementById('fandom-stamp-btn-hero');
    if (stampBtn) {
      try {
        var saved = JSON.parse(localStorage.getItem('dc_fandom_letter_streak_hero') || '{}');
        var todayInit = new Date().toISOString().slice(0, 10);
        if (saved.lastDate === todayInit && saved.streak) {
          stampBtn.textContent = '🌺 오늘 사랑방 출석 완료! 연속 동행 기록: ' + saved.streak + ' 일째';
        }
      } catch (_) {}
      stampBtn.addEventListener('click', function () { stampMorningLetter(stampBtn); });
    }

    // 3. Share buttons
    document.querySelectorAll('.share-btn, [data-hero-share]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        shareCurrentPage(btn, btn.getAttribute('data-hero-share') || 'native');
      });
    });

    // 4. Story newsletter forms
    document.querySelectorAll('form.nl-form').forEach(function (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var input = form.querySelector('input[type="email"]');
        var btn = form.querySelector('button[type="submit"]');
        var em = input ? String(input.value || '').trim() : '';
        if (!em || em.indexOf('@') === -1) return;
        if (btn) {
          btn.disabled = true;
          btn.textContent = '등록 중...';
        }
        var slug = form.getAttribute('data-source') || window.location.pathname.split('/').pop() || 'hero_story';
        fetch('https://api.truthofmarket.com/api/crm/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ div_code: 'HERO', email: em, interest: 'hero_radio_letter', source: slug })
        }).then(function () {
          if (btn) btn.textContent = '✅ 무료 구독 완료!';
          if (input) input.value = '';
        }).catch(function () {
          if (btn) {
            btn.disabled = false;
            btn.textContent = '무료 구독하기';
          }
        });
      });
    });

    // 5. Analytics landing_view beacon (skip owner/internal)
    var metaEl = document.querySelector('meta[name="dc-utm-content"]');
    if (!isOwnerExcluded() && !navigator.webdriver && metaEl) {
      try {
        var sp = new URLSearchParams(window.location.search || '');
        fetch('https://api.truthofmarket.com/api/analytics/event', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            div_code: 'HERO',
            event_name: 'landing_view',
            utm_source: sp.get('utm_source') || 'seo',
            utm_medium: sp.get('utm_medium') || 'seo_article',
            utm_campaign: window.location.pathname.split('/').pop() || 'hero_story',
            utm_content: sp.get('utm_content') || metaEl.getAttribute('content') || ''
          })
        }).catch(function () {});
      } catch (_) {}
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindAll);
  } else {
    bindAll();
  }
})();
