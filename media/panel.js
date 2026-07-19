// Redmine工数記録パネル.dc.html のデザイン/挙動をVS Code Webview用に移植したもの。
// dc-runtime(support.js)はデザインプレビュー専用のツールなのでここでは使わない。
(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const root = document.getElementById('root');

  /** @type {{data: any, errorMessage: string|null, active: {kind:'candidate',key:string,issue:any}|{kind:'direct'}|null,
   *  fTime: string, fAct: string|null, fCom: string, fTouched: boolean, submitting: boolean, submitError: string|null,
   *  dVal: string, dStatus: 'idle'|'loading'|'preview'|'error'|'confirmed', dIssue: any, dErr: string, focusTime: boolean}} */
  let state = {
    data: null,
    errorMessage: null,
    active: null,
    fTime: '',
    fAct: null,
    fCom: '',
    fTouched: false,
    submitting: false,
    submitError: null,
    dVal: '',
    dStatus: 'idle',
    dIssue: null,
    dErr: '',
    focusTime: false,
  };

  /** @type {Map<string, any>} 直近のrender()で描画した候補行のkey→issue */
  let rowsByKey = new Map();
  let directDebounce = null;

  function post(msg) {
    vscode.postMessage(msg);
  }

  // ---- IMPLEMENTATION_PLAN (1).md の注記どおり、時間パースはWebview側に複製する ----
  function parseTime(s) {
    s = (s || '').trim();
    let m;
    if ((m = s.match(/^(\d{1,2}):([0-5]?\d)$/))) return Number(m[1]) + Number(m[2]) / 60;
    if ((m = s.match(/^(\d+)\s*m$/i))) return Number(m[1]) / 60;
    if ((m = s.match(/^(\d+(?:\.\d+)?)\s*h?$/i))) return Number(m[1]);
    return null;
  }
  function fmt(h) {
    return String(Math.round(h * 100) / 100);
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  // ---------------- state transitions ----------------

  function resetForm() {
    state.fTime = '';
    state.fCom = '';
    state.fTouched = false;
    state.submitError = null;
    state.submitting = false;
  }

  function pickDefaultActivity(activities) {
    if (!activities || !activities.length) return null;
    const def = activities.find((a) => a.isDefault);
    return String((def || activities[0]).id);
  }

  function openRow(key, issue) {
    if (state.active && state.active.kind === 'candidate' && state.active.key === key) {
      state.active = null;
      render();
      return;
    }
    state.active = { kind: 'candidate', key, issue };
    resetForm();
    if (state.dStatus === 'confirmed') state.dStatus = 'preview';
    state.focusTime = true;
    render();
  }

  function confirmDirect() {
    if (!state.dIssue) return;
    state.dStatus = 'confirmed';
    state.active = { kind: 'direct' };
    resetForm();
    state.focusTime = true;
    render();
  }

  function cancelForm() {
    if (state.active && state.active.kind === 'direct') {
      state.dStatus = 'preview';
    }
    state.active = null;
    state.submitError = null;
    render();
  }

  function submit() {
    const h = parseTime(state.fTime);
    const okH = !!(h && h > 0 && h <= 24);
    if (!okH) {
      state.fTouched = true;
      render();
      return;
    }
    const issue = state.active && state.active.kind === 'candidate' ? state.active.issue : state.dIssue;
    if (!issue) return;
    if (state.fAct == null || !Number.isFinite(Number(state.fAct))) {
      state.submitError = '作業分類を選択してください';
      render();
      return;
    }
    state.submitting = true;
    state.submitError = null;
    render();
    post({
      type: 'submit',
      payload: {
        issueId: issue.id,
        hours: h,
        activityId: Number(state.fAct),
        comments: state.fCom.slice(0, 255),
      },
    });
  }

  function closeFormAfterSuccess() {
    state.active = null;
    state.dVal = '';
    state.dStatus = 'idle';
    state.dIssue = null;
    state.dErr = '';
    resetForm();
    render();
  }

  function onDirectInput(raw) {
    const v = raw.replace(/[^0-9]/g, '').slice(0, 6);
    clearTimeout(directDebounce);
    if (!v) {
      state.dVal = '';
      state.dStatus = 'idle';
      state.dIssue = null;
      state.dErr = '';
      render();
      return;
    }
    state.dVal = v;
    state.dStatus = 'idle';
    state.dErr = '';
    render();
    directDebounce = setTimeout(() => fetchDirect(v), 450);
  }

  function fetchDirect(v) {
    state.dStatus = 'loading';
    state.dErr = '';
    state.dIssue = null;
    render();
    post({ type: 'lookupIssue', issueId: Number(v) });
  }

  function onDirectKeyDown(e) {
    if (e.key !== 'Enter') return;
    if (state.dStatus === 'preview' && state.dIssue) {
      confirmDirect();
    } else if (state.dVal) {
      clearTimeout(directDebounce);
      fetchDirect(state.dVal);
    }
  }

  // ---------------- incoming messages ----------------

  window.addEventListener('message', (event) => {
    const msg = event.data;
    switch (msg.type) {
      case 'state': {
        state.data = msg.payload;
        state.errorMessage = null;
        if (state.fAct == null) {
          state.fAct = pickDefaultActivity(msg.payload.activities);
        }
        render();
        break;
      }
      case 'lookupResult': {
        if (state.dVal && Number(state.dVal) === msg.issueId) {
          if (msg.result.ok) {
            state.dStatus = 'preview';
            state.dIssue = msg.result.issue;
          } else {
            state.dStatus = 'error';
            state.dErr = msg.result.error;
          }
          render();
        }
        break;
      }
      case 'submitResult': {
        if (msg.result.ok) {
          closeFormAfterSuccess();
        } else {
          state.submitting = false;
          state.submitError = msg.result.error;
          render();
        }
        break;
      }
      case 'error': {
        state.errorMessage = msg.message;
        render();
        break;
      }
    }
  });

  // ---------------- rendering ----------------

  function renderForm() {
    const activities = (state.data && state.data.activities) || [];
    const tv = state.fTime.trim();
    const ph = tv ? parseTime(tv) : null;
    const okH = !!(ph && ph > 0 && ph <= 24);
    const remain = 255 - state.fCom.length;
    return `
      <div class="az-form">
        <div class="az-form-row">
          <input class="az-input" data-field="time" type="text" value="${esc(state.fTime)}" placeholder="1.5 / 1:30 / 45m" spellcheck="false" autocomplete="off">
          <select class="az-select" data-field="activity">
            ${activities.map((a) => `<option value="${a.id}" ${String(a.id) === String(state.fAct) ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
          </select>
        </div>
        ${tv && okH ? `<div class="az-hint">= ${fmt(ph)} h</div>` : ''}
        ${(tv && !okH) || (state.fTouched && !tv) ? `<div class="az-error">${tv ? '形式: 1.5 / 1:30 / 45m' : '時間を入力してください'}</div>` : ''}
        <textarea class="az-textarea" data-field="comment" placeholder="コメント（任意）" rows="2">${esc(state.fCom)}</textarea>
        ${state.submitError ? `<div class="az-error">${esc(state.submitError)}</div>` : ''}
        <div class="az-form-actions">
          <span class="az-remain-count">残り ${remain}</span>
          <span class="az-spacer"></span>
          <button type="button" class="az-btn" data-action="cancel-form" ${state.submitting ? 'disabled' : ''}>取消</button>
          <button type="button" class="az-btn-primary" data-action="submit" ${state.submitting ? 'disabled' : ''}>${state.submitting ? '記録中…' : '記録'}</button>
        </div>
      </div>`;
  }

  function renderHeader(data) {
    const total = data.todayTotal;
    const target = data.targetHours;
    const done = total >= target;
    const pct = target > 0 ? Math.min(100, (total / target) * 100) : 0;
    const d = new Date();
    const dateLabel = `${d.getMonth() + 1}月${d.getDate()}日 (${'日月火水木金土'[d.getDay()]})`;
    return `
      <div class="az-header">
        <div class="az-header-row">
          <span class="az-label">今日の進捗</span>
          <span class="az-spacer"></span>
          <span class="az-date">${esc(dateLabel)}</span>
          <button type="button" class="az-icon-btn" data-action="refresh" title="再読み込み" aria-label="再読み込み">↻</button>
        </div>
        <div class="az-total-row">
          <span class="az-total">${fmt(total)}</span>
          <span class="az-goal">/ ${fmt(target)} h</span>
          <span class="az-spacer"></span>
          ${done ? `<span class="az-done">目標達成</span>` : `<span class="az-remain">残り ${fmt(Math.max(0, target - total))} h</span>`}
        </div>
        <div class="az-progress"><div class="az-progress-bar" style="width:${pct}%"></div></div>
      </div>`;
  }

  function renderRowButton(issue, key, extraClass) {
    rowsByKey.set(key, issue);
    const isOpen = state.active && state.active.kind === 'candidate' && state.active.key === key;
    return `
      <div>
        <button type="button" class="az-row-btn ${extraClass || ''}" data-action="open-row" data-key="${esc(key)}">
          <div class="az-row-top">
            <span class="az-row-num">#${esc(issue.id)}</span>
            <span class="az-row-subject">${esc(issue.subject)}</span>
          </div>
          <div class="az-row-project">${esc(issue.project)}</div>
        </button>
        ${isOpen ? renderForm() : ''}
      </div>`;
  }

  function renderBranch(data) {
    const branchCand = data.candidates.find((c) => c.source === 'branch');
    if (!data.branch && !branchCand) return '';
    return `
      <div class="az-section">
        <div class="az-section-title-row">
          <span class="az-label">ブランチから検出</span>
          <span class="az-branch-text">${esc(data.branch || '')}</span>
        </div>
        ${branchCand ? renderRowButton(branchCand.issue, 'br', 'az-branch-row') : `<div class="az-empty">対応するチケットが見つかりませんでした</div>`}
      </div>`;
  }

  function renderGroups(data) {
    const groups = [
      { label: '担当中', prefix: 'a', items: data.candidates.filter((c) => c.source === 'assigned') },
      { label: '最近の記録', prefix: 'r', items: data.candidates.filter((c) => c.source === 'recent') },
    ].filter((g) => g.items.length);
    return groups
      .map(
        (g) => `
      <div>
        <div class="az-group-title">${esc(g.label)}</div>
        ${g.items.map((c, i) => renderRowButton(c.issue, `${g.prefix}${i}`, '')).join('')}
      </div>`,
      )
      .join('');
  }

  function renderDirect() {
    const showPreview = state.dStatus === 'preview' && state.dIssue;
    const showConfirmed = state.dStatus === 'confirmed' && state.dIssue && state.active && state.active.kind === 'direct';
    return `
      <div class="az-direct">
        <div class="az-group-title">番号で指定</div>
        <div class="az-direct-input-wrap">
          <input class="az-input az-input-wide" id="az-direct-input" type="text" inputmode="numeric" spellcheck="false" placeholder="#1234" value="${esc(state.dVal)}">
          ${
            state.dStatus === 'loading'
              ? `<div class="az-loading"><span class="az-spinner"></span>取得中…</div>`
              : ''
          }
          ${
            state.dStatus === 'error'
              ? `<div class="az-error az-direct-error">${esc(state.dErr)}</div>`
              : ''
          }
          ${
            showPreview
              ? `<button type="button" class="az-preview-btn" data-action="confirm-direct">
                  <div class="az-row-top"><span class="az-row-num">#${esc(state.dIssue.id)}</span><span class="az-row-subject">${esc(state.dIssue.subject)}</span></div>
                  <div class="az-preview-bottom"><span class="az-row-subject">${esc(state.dIssue.project)}</span><span>Enterで入力へ</span></div>
                </button>`
              : ''
          }
        </div>
        ${
          showConfirmed
            ? `<div class="az-confirmed">
                <div class="az-confirmed-top"><span class="az-row-num">#${esc(state.dIssue.id)}</span><span class="az-row-subject">${esc(state.dIssue.subject)}</span></div>
                <div class="az-row-project">${esc(state.dIssue.project)}</div>
              </div>
              ${renderForm()}`
            : ''
        }
      </div>`;
  }

  function renderEntries(data) {
    return `
      <div class="az-section az-entries">
        <div class="az-entries-header">
          <span class="az-label">今日の記録</span>
          <span class="az-badge">${data.todayEntries.length}</span>
        </div>
        ${data.todayEntries
          .map(
            (e) => `
          <div class="az-entry">
            <div class="az-entry-top">
              <span class="az-row-num">#${esc(e.issueId)}</span>
              <span class="az-row-subject">${esc(e.issueSubject)}</span>
              <span class="az-entry-hours">${fmt(e.hours)}h</span>
            </div>
            <div class="az-entry-sub">${esc([e.activityName, e.comments].filter(Boolean).join(' · '))}</div>
          </div>`,
          )
          .join('')}
      </div>`;
  }

  function renderFooter(data) {
    const url = (data.redmineUrl || '').replace(/\/+$/, '');
    const href = url
      ? `${url}/time_entries?utf8=%E2%9C%93&f%5B%5D=spent_on&op%5Bspent_on%5D=t&f%5B%5D=user_id&op%5Buser_id%5D=%3D&v%5Buser_id%5D%5B%5D=me`
      : '';
    if (!href) return '';
    return `
      <div class="az-footer">
        <a href="${esc(href)}">Redmineで今日の記録を開く</a>
      </div>`;
  }

  function render() {
    const activeEl = document.activeElement;
    const focusInfo =
      activeEl && root.contains(activeEl)
        ? {
            selector: activeEl.id
              ? `#${activeEl.id}`
              : activeEl.dataset && activeEl.dataset.field
                ? `[data-field="${activeEl.dataset.field}"]`
                : null,
            start: 'selectionStart' in activeEl ? activeEl.selectionStart : null,
            end: 'selectionStart' in activeEl ? activeEl.selectionEnd : null,
          }
        : null;

    rowsByKey = new Map();
    const data = state.data;

    if (!data) {
      root.innerHTML = state.errorMessage
        ? `<div class="az-empty az-error">${esc(state.errorMessage)}</div>
           <div style="padding:0 12px;"><button type="button" class="az-btn" data-action="refresh">再読み込み</button></div>`
        : `<div class="az-empty">読み込み中…</div>`;
      return;
    }

    root.innerHTML = `
      <div class="az-root">
        ${state.errorMessage ? `<div class="az-error az-banner-error">${esc(state.errorMessage)}</div>` : ''}
        ${renderHeader(data)}
        ${renderBranch(data)}
        ${renderGroups(data)}
        ${renderDirect()}
        ${renderEntries(data)}
        <div class="az-spacer"></div>
        ${renderFooter(data)}
      </div>`;

    if (state.focusTime) {
      state.focusTime = false;
      const el = root.querySelector('[data-field="time"]');
      if (el) {
        el.focus();
        if (el.select) el.select();
      }
    } else if (focusInfo && focusInfo.selector) {
      const el = root.querySelector(focusInfo.selector);
      if (el) {
        el.focus();
        if (typeof focusInfo.start === 'number' && el.setSelectionRange) {
          try {
            el.setSelectionRange(focusInfo.start, focusInfo.end);
          } catch {
            // 一部のinput type ではselectionRangeが使えないため無視する
          }
        }
      }
    }
  }

  // ---------------- event delegation ----------------

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'open-row') {
      const key = btn.dataset.key;
      const issue = rowsByKey.get(key);
      if (issue) openRow(key, issue);
    } else if (action === 'confirm-direct') {
      confirmDirect();
    } else if (action === 'cancel-form') {
      cancelForm();
    } else if (action === 'submit') {
      submit();
    } else if (action === 'refresh') {
      post({ type: 'refresh' });
    }
  });

  root.addEventListener('input', (e) => {
    const target = e.target;
    if (target.id === 'az-direct-input') {
      onDirectInput(target.value);
      return;
    }
    const field = target.dataset && target.dataset.field;
    if (field === 'time') {
      state.fTime = target.value;
      state.fTouched = false;
      render();
    } else if (field === 'comment') {
      state.fCom = target.value.slice(0, 255);
      render();
    }
  });

  root.addEventListener('change', (e) => {
    if (e.target.dataset && e.target.dataset.field === 'activity') {
      state.fAct = e.target.value;
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.target.id === 'az-direct-input') onDirectKeyDown(e);
  });

  post({ type: 'ready' });
})();
