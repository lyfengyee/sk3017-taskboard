/* ===========================================================
   团队任务看板 · 前端交互（静态原型，数据未落库）
   1. 底部选项控制面板显隐
   2. 卡片跨列拖拽（仅移动 DOM，刷新即还原）
   3. 添加卡片 / 收件箱快速记录（前端临时数据）
   =========================================================== */

(function () {
  'use strict';

  const workspace = document.getElementById('workspace');
  let dragging = null;

  /* ---------------- 底部选项：控制面板显隐 ---------------- */
  const navButtons = Array.from(document.querySelectorAll('.nav-btn'));

  function syncEmptyState() {
    const visible = document.querySelectorAll('.panel:not(.is-hidden)').length;
    workspace.classList.toggle('all-hidden', visible === 0);
  }

  navButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      const panel = document.getElementById(btn.dataset.target);
      if (!panel) return;
      const willHide = !panel.classList.contains('is-hidden');
      panel.classList.toggle('is-hidden', willHide);
      btn.classList.toggle('is-on', !willHide);
      btn.setAttribute('aria-pressed', String(!willHide));
      syncEmptyState();
    });
  });

  function showPanel(targetId) {
    const panel = document.getElementById(targetId);
    const btn = navButtons.find(function (b) { return b.dataset.target === targetId; });
    if (panel && panel.classList.contains('is-hidden')) {
      panel.classList.remove('is-hidden');
      if (btn) {
        btn.classList.add('is-on');
        btn.setAttribute('aria-pressed', 'true');
      }
      syncEmptyState();
    }
  }

  /* ---------------- 计数 ---------------- */
  function updateCounts() {
    document.querySelectorAll('.list').forEach(function (list) {
      const cards = list.querySelectorAll('.cards .card').length;
      const badge = list.querySelector('.list-count');
      if (badge) badge.textContent = String(cards);
    });
  }

  /* ---------------- 拖拽（事件委托，兼容动态新增卡片） ---------------- */
  function findDropTarget(y, zone) {
    const items = Array.from(zone.querySelectorAll('.card:not(.dragging)'));
    let closest = null;
    let closestOffset = Number.NEGATIVE_INFINITY;

    items.forEach(function (child) {
      const box = child.getBoundingClientRect();
      const offset = y - box.top - box.height / 2;
      if (offset < 0 && offset > closestOffset) {
        closestOffset = offset;
        closest = child;
      }
    });
    return closest;
  }

  document.addEventListener('dragstart', function (e) {
    const card = e.target.closest ? e.target.closest('.card') : null;
    if (!card) return;
    dragging = card;
    card.classList.add('dragging');
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', (card.querySelector('h4') || {}).textContent || '');
    }
  });

  document.addEventListener('dragend', function () {
    if (dragging) dragging.classList.remove('dragging');
    dragging = null;
    document.querySelectorAll('.cards').forEach(function (z) {
      z.classList.remove('drag-over');
    });
    updateCounts();
  });

  document.querySelectorAll('.cards').forEach(function (zone) {
    zone.addEventListener('dragover', function (e) {
      if (!dragging) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      zone.classList.add('drag-over');
    });

    zone.addEventListener('dragleave', function (e) {
      if (!zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
    });

    zone.addEventListener('drop', function (e) {
      e.preventDefault();
      zone.classList.remove('drag-over');
      if (!dragging) return;

      const after = findDropTarget(e.clientY, zone);
      if (after) zone.insertBefore(dragging, after);
      else zone.appendChild(dragging);

      const status = zone.dataset.status;
      dragging.classList.toggle('is-done', status === 'done');
      updateCounts();
    });
  });

  /* ---------------- 添加卡片 ---------------- */
  function escapeHtml(str) {
    return str.replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function buildCard(title) {
    const card = document.createElement('article');
    card.className = 'card';
    card.draggable = true;
    card.innerHTML =
      '<h4>' + escapeHtml(title) + '</h4>' +
      '<p>新建的卡片，还没填描述</p>' +
      '<div class="card-meta">' +
      '<span class="chip chip-low">低</span>' +
      '<span class="who" title="负责人：李">李</span>' +
      '<span class="due">未定</span>' +
      '</div>';
    return card;
  }

  function openEditor(trigger) {
    if (trigger.dataset.editing === '1') return;
    trigger.dataset.editing = '1';

    const box = document.createElement('div');
    box.className = 'card-editor';
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = '卡片标题，回车保存，Esc 取消';
    box.appendChild(input);

    const zone = trigger.parentNode.querySelector('.cards');
    trigger.parentNode.insertBefore(box, trigger);
    input.focus();

    function close() {
      if (box.parentNode) box.remove();
      delete trigger.dataset.editing;
    }

    input.addEventListener('blur', close);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        close();
        return;
      }
      if (e.key === 'Enter') {
        const title = input.value.trim();
        if (!title) return;
        zone.appendChild(buildCard(title));
        updateCounts();
        input.value = '';
      }
    });
  }

  document.querySelectorAll('.add-card').forEach(function (btn) {
    btn.addEventListener('click', function () { openEditor(btn); });
  });

  /* ---------------- 收件箱快速记录 ---------------- */
  const inboxList = document.querySelector('.inbox-list');
  const inboxInput = document.querySelector('.inline-add input');

  if (inboxInput && inboxList) {
    inboxInput.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      const text = inboxInput.value.trim();
      if (!text) return;

      const item = document.createElement('article');
      item.className = 'mini-card';
      item.innerHTML =
        '<h4>' + escapeHtml(text) + '</h4>' +
        '<p>刚刚记录，待整理进看板</p>' +
        '<div class="mini-meta">' +
        '<span class="chip chip-mid">中</span>' +
        '<span class="mini-time">刚刚</span>' +
        '</div>';

      inboxList.insertBefore(item, inboxList.firstChild);
      inboxInput.value = '';

      const badge = document.querySelector('#panel-inbox .count');
      if (badge) badge.textContent = String(inboxList.querySelectorAll('.mini-card').length);
    });
  }

  /* ---------------- 顶部按钮 / 计划区按钮 ---------------- */
  const createBtn = document.getElementById('btn-create');
  if (createBtn) {
    createBtn.addEventListener('click', function () {
      showPanel('panel-board');
      const addBtn = document.querySelector('#panel-board .add-card');
      if (addBtn) {
        addBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        openEditor(addBtn);
      }
    });
  }

  const gotoBtn = document.getElementById('hero-goto');
  if (gotoBtn) {
    gotoBtn.addEventListener('click', function () {
      showPanel('panel-board');
    });
  }

  const heroClose = document.querySelector('.hero-close');
  const heroCard = document.querySelector('.hero-card');
  if (heroClose && heroCard) {
    heroClose.addEventListener('click', function () {
      heroCard.style.transition = 'opacity .18s, transform .18s';
      heroCard.style.opacity = '0';
      heroCard.style.transform = 'scale(.98)';
      setTimeout(function () { heroCard.remove(); }, 180);
    });
  }

  /* ---------------- 用户菜单 ---------------- */
  const userBtn = document.getElementById('user-btn');
  const userPopover = document.getElementById('user-popover');
  const logoutBtn = document.getElementById('btn-logout');

  function closePopover() {
    if (!userPopover || userPopover.hidden) return;
    userPopover.hidden = true;
    if (userBtn) userBtn.setAttribute('aria-expanded', 'false');
  }

  if (userBtn && userPopover) {
    userBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      const willOpen = userPopover.hidden;
      userPopover.hidden = !willOpen;
      userBtn.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('click', function (e) {
      if (userPopover.hidden) return;
      if (userPopover.contains(e.target)) return;
      closePopover();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closePopover();
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener('click', function () {
      logoutBtn.disabled = true;
      logoutBtn.textContent = '正在退出…';
      fetch('/api/logout', { method: 'POST' })
        .then(function (res) { return res.json().catch(function () { return {}; }); })
        .then(function () { window.location.href = '/login'; })
        .catch(function () {
          logoutBtn.disabled = false;
          logoutBtn.textContent = '退出登录';
          window.alert('退出失败，请检查网络后重试');
        });
    });
  }

  updateCounts();
})();
