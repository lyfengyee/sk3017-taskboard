/* ===========================================================
   团队任务看板 · 前端交互
   1. 底部选项控制面板显隐
   2. 卡片跨列拖拽（M4 再做持久化）
   3. 任务新建 / 编辑 / 删除（调 /api/tasks）
   =========================================================== */

(function () {
  'use strict';

  const workspace = document.getElementById('workspace');
  let dragging = null;
  let suppressClick = false;
  let dragOrigin = null;

  // 当前登录用户，判权限用（模板 body 上的 data-user-id）
  const currentUserId = Number(document.body.dataset.userId || 0);

  const PRIORITY_LABEL = { high: '高', medium: '中', low: '低' };
  const PRIORITY_CLASS = { high: 'chip-hi', medium: 'chip-mid', low: 'chip-low' };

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
      const cards = list.querySelectorAll('.cards .card:not(.is-filtered)').length;
      const badge = list.querySelector('.list-count');
      if (badge) badge.textContent = String(cards);
    });
  }

  /* ---------------- 筛选（按负责人 / 优先级） ---------------- */
  const filterAssignee = document.getElementById('filter-assignee');
  const filterPriority = document.getElementById('filter-priority');
  const filterHint = document.getElementById('filter-hint');

  function filterIsOn() {
    return Boolean(
      (filterAssignee && filterAssignee.value) || (filterPriority && filterPriority.value)
    );
  }

  function cardMatches(card) {
    const who = card.querySelector('.who');
    const owner = who ? Number(who.dataset.userId) : 0;

    if (filterAssignee && filterAssignee.value) {
      const want = filterAssignee.value;
      if (want === 'mine') {
        if (owner !== currentUserId) return false;
      } else if (owner !== Number(want)) {
        return false;
      }
    }

    if (filterPriority && filterPriority.value) {
      const chip = card.querySelector('.chip');
      const p = chip && chip.dataset.priority ? chip.dataset.priority : '';
      if (p !== filterPriority.value) return false;
    }
    return true;
  }

  function applyFilters() {
    if (!filterAssignee && !filterPriority) return;

    const on = filterIsOn();
    let visible = 0;

    document.querySelectorAll('.cards .card').forEach(function (card) {
      const show = !on || cardMatches(card);
      card.classList.toggle('is-filtered', !show);
      if (show) visible += 1;
    });

    updateCounts();

    if (filterHint) {
      filterHint.textContent = on ? '筛选中 · 共 ' + visible + ' 张' : '';
    }
  }

  if (filterAssignee) filterAssignee.addEventListener('change', applyFilters);
  if (filterPriority) filterPriority.addEventListener('change', applyFilters);

  /* ---------------- 拖拽（落位即持久化） ---------------- */
  function findDropTarget(y, zone) {
    const items = Array.from(zone.querySelectorAll('.card:not(.dragging):not(.is-filtered)'));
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

  function zoneOf(status) {
    return document.querySelector('.cards[data-status="' + status + '"]');
  }

  function columnIds(status) {
    const zone = zoneOf(status);
    if (!zone) return [];
    return Array.from(zone.querySelectorAll('.card')).map(function (c) {
      return Number(c.dataset.id);
    });
  }

  function rollbackDrag(card, origin) {
    if (!card || !origin || !origin.parent) return;
    if (origin.next && origin.next.parentNode === origin.parent) {
      origin.parent.insertBefore(card, origin.next);
    } else {
      origin.parent.appendChild(card);
    }
    card.classList.toggle('is-done', origin.status === 'done');
    updateCounts();
    applyFilters();
  }

  function persistMove(card, newStatus) {
    const origin = dragOrigin;
    const oldStatus = origin ? origin.status : newStatus;
    const columns = [];

    // 跨列时起点列也要重排：少了一张，后面的往前挪
    if (oldStatus !== newStatus) {
      columns.push({ status: oldStatus, ids: columnIds(oldStatus) });
    }
    columns.push({ status: newStatus, ids: columnIds(newStatus) });

    apiFetch('/api/tasks/reorder', { method: 'PUT', body: { columns: columns } })
      .then(function (res) {
        if (!res) return;

        const skipped = (res.data && res.data.skipped) || [];
        if (res.code !== 0) {
          toast(res.msg || '位置保存失败', 'error');
          rollbackDrag(card, origin);
          return;
        }
        if (skipped.length) {
          // 有的卡片不让动，界面和服务端已经不一致，刷新最稳
          toast(skipped[0].reason + '，正在刷新', 'error');
          setTimeout(function () { window.location.reload(); }, 900);
          return;
        }
        card.classList.toggle('is-done', newStatus === 'done');
        applyFilters();
      })
      .catch(function () {
        toast('网络异常，位置没保存，已还原', 'error');
        rollbackDrag(card, origin);
      });
  }

  document.addEventListener('dragstart', function (e) {
    const card = e.target.closest ? e.target.closest('.card') : null;
    if (!card) return;
    // 批量管理模式下不拖拽，避免和勾选冲突
    const list = card.closest('.list');
    if (list && list.classList.contains('is-batch')) {
      e.preventDefault();
      return;
    }
    dragging = card;
    // 记住落点之前的位置，后端拒绝时按这个回滚
    dragOrigin = {
      parent: card.parentNode,
      next: card.nextElementSibling,
      status: card.closest('.cards').dataset.status
    };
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
    // 拖完浏览器会补一次 click，短暂屏蔽，避免误开弹窗
    suppressClick = true;
    setTimeout(function () { suppressClick = false; }, 150);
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
      persistMove(dragging, status);
    });
  });

  /* ---------------- 轻提示 ---------------- */
  let toastTimer = null;

  function toast(text, type) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.className = 'toast is-on' + (type ? ' is-' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  /* ---------------- 统一请求封装：401 与异常响应集中处理 ---------------- */
  function apiFetch(url, options) {
    const opts = Object.assign({}, options);
    if (opts.body && typeof opts.body !== 'string') {
      opts.body = JSON.stringify(opts.body);
    }
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});

    return fetch(url, opts)
      .then(function (res) {
        return res.json().catch(function () {
          return { code: -1, msg: '服务返回的内容解析不了，看看后端是不是报错了' };
        });
      })
      .then(function (data) {
        if (data.code === 401) {
          toast('登录已过期，正在跳转登录页…', 'error');
          setTimeout(function () { window.location.href = '/login'; }, 700);
          return null;
        }
        return data;
      });
  }

  /* ---------------- 任务弹窗 ---------------- */
  const modal = document.getElementById('task-modal');
  const tfForm = document.getElementById('task-form');
  const tfTitle = document.getElementById('tf-title');
  const tfTitleInput = document.getElementById('tf-title-input');
  const tfDesc = document.getElementById('tf-desc');
  const tfAssignee = document.getElementById('tf-assignee');
  const tfPriority = document.getElementById('tf-priority');
  const tfStatus = document.getElementById('tf-status');
  const tfDue = document.getElementById('tf-due');
  const tfMsg = document.getElementById('tf-msg');
  const tfLock = document.getElementById('tf-lock');
  const tfSave = document.getElementById('tf-save');
  const tfDelete = document.getElementById('tf-delete');
  const tfTitleField = tfTitleInput ? tfTitleInput.closest('.field') : null;
  const tfInputs = [tfTitleInput, tfDesc, tfAssignee, tfPriority, tfStatus, tfDue];

  let currentTaskId = null;
  // 新建任务时默认负责人＝当前登录用户（模板里已经 selected）
  const defaultAssignee = tfAssignee ? tfAssignee.value : '';

  function setTfMsg(text, type) {
    if (!tfMsg) return;
    tfMsg.textContent = text || '';
    tfMsg.className = 'tf-msg' + (type ? ' is-' + type : '');
  }

  function openModal(task, presetStatus) {
    if (!modal) return;
    currentTaskId = task && task.id ? Number(task.id) : null;

    // 负责人是别人时只读：看得见但改不了，省得点了保存才吃 403
    const readOnly = !!(task && task.assignee && Number(task.assignee.id) !== currentUserId);

    tfTitle.textContent = readOnly ? '查看任务' : (task ? '编辑任务' : '新建任务');
    tfTitleInput.value = task ? task.title : '';
    tfDesc.value = task && task.description ? task.description : '';
    tfAssignee.value = task ? (task.assignee ? String(task.assignee.id) : '') : defaultAssignee;
    tfPriority.value = task ? task.priority : 'medium';
    tfStatus.value = task ? task.status : (presetStatus || 'todo');
    tfDue.value = task && task.due_date ? task.due_date : '';

    tfTitleField.classList.remove('is-invalid');
    tfInputs.forEach(function (el) { if (el) el.disabled = readOnly; });

    tfDelete.hidden = !task || readOnly;
    tfDelete.disabled = false;
    tfSave.hidden = readOnly;
    tfSave.disabled = false;
    tfSave.textContent = '保存';

    if (tfLock) {
      tfLock.hidden = !readOnly;
      tfLock.textContent = readOnly
        ? '这个任务由 ' + (task.assignee.label || ('用户#' + task.assignee.id)) + ' 负责，只有他能修改。'
        : '';
    }

    setTfMsg('');
    modal.hidden = false;
    if (!readOnly) tfTitleInput.focus();
  }

  function closeModal() {
    modal.hidden = true;
    currentTaskId = null;
  }

  function cardEl(task) {
    const card = document.createElement('article');
    card.className = 'card' + (task.status === 'done' ? ' is-done' : '');
    card.draggable = true;
    card.dataset.id = task.id;

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'card-check';
    check.setAttribute('aria-label', '选择任务');
    card.appendChild(check);

    const title = document.createElement('h4');
    title.textContent = task.title;
    card.appendChild(title);

    if (task.description) {
      const desc = document.createElement('p');
      desc.textContent = task.description;
      card.appendChild(desc);
    }

    const meta = document.createElement('div');
    meta.className = 'card-meta';

    const chip = document.createElement('span');
    chip.className = 'chip ' + (PRIORITY_CLASS[task.priority] || 'chip-low');
    chip.dataset.priority = task.priority;
    chip.textContent = PRIORITY_LABEL[task.priority] || task.priority;
    meta.appendChild(chip);

    if (task.assignee) {
      const who = document.createElement('span');
      who.className = 'who';
      who.title = task.assignee.label;
      who.dataset.userId = task.assignee.id;
      who.style.background = task.assignee.color;
      who.textContent = task.assignee.initial;
      meta.appendChild(who);
    }

    const due = document.createElement('span');
    due.className = 'due';
    due.dataset.date = task.due_date || '';
    due.textContent = task.due_date ? task.due_date.slice(5) : '未定';
    meta.appendChild(due);

    card.appendChild(meta);
    return card;
  }

  function placeCard(task) {
    const old = document.querySelector('.card[data-id="' + task.id + '"]');
    if (old) old.remove();
    const zone = document.querySelector('.cards[data-status="' + task.status + '"]');
    if (zone) {
      const card = cardEl(task);
      const list = zone.closest('.list');
      if (list && list.classList.contains('is-batch')) card.draggable = false;
      zone.appendChild(card);
      if (list) syncBatchBar(list);
    }
    updateCounts();
    applyFilters();
  }

  function taskFromCard(card) {
    const zone = card.closest('.cards');
    const chip = card.querySelector('.chip');
    const who = card.querySelector('.who');
    const due = card.querySelector('.due');
    const desc = card.querySelector('p');
    return {
      id: Number(card.dataset.id),
      title: card.querySelector('h4').textContent,
      description: desc ? desc.textContent : '',
      status: zone ? zone.dataset.status : 'todo',
      priority: chip && chip.dataset.priority ? chip.dataset.priority : 'medium',
      assignee: who ? { id: Number(who.dataset.userId), label: who.title || '' } : null,
      due_date: due && due.dataset.date ? due.dataset.date : null
    };
  }

  function saveTask() {
    const payload = {
      title: tfTitleInput.value.trim(),
      description: tfDesc.value.trim(),
      status: tfStatus.value,
      priority: tfPriority.value,
      assignee_id: tfAssignee.value ? Number(tfAssignee.value) : null,
      due_date: tfDue.value || null
    };

    if (!payload.title) {
      tfTitleField.classList.add('is-invalid');
      document.getElementById('tf-err-title').textContent = '标题不能为空';
      tfTitleInput.focus();
      return;
    }
    tfTitleField.classList.remove('is-invalid');

    const isEdit = currentTaskId !== null;
    tfSave.disabled = true;
    tfSave.textContent = '保存中…';
    setTfMsg('正在保存…');

    apiFetch(isEdit ? '/api/tasks/' + currentTaskId : '/api/tasks', {
      method: isEdit ? 'PATCH' : 'POST',
      body: payload
    })
      .then(function (res) {
        tfSave.disabled = false;
        tfSave.textContent = '保存';
        if (!res) return;
        if (res.code !== 0) {
          setTfMsg(res.msg || '保存失败', 'error');
          return;
        }
        placeCard(res.data);
        toast(res.msg || '已保存', 'ok');
        closeModal();
      })
      .catch(function () {
        tfSave.disabled = false;
        tfSave.textContent = '保存';
        setTfMsg('网络异常，保存失败，请检查服务是否启动', 'error');
      });
  }

  function removeTask() {
    if (currentTaskId === null) return;
    if (!window.confirm('确定删除这个任务吗？删除后不可恢复。')) return;

    tfDelete.disabled = true;
    tfDelete.textContent = '删除中…';

    apiFetch('/api/tasks/' + currentTaskId, { method: 'DELETE' })
      .then(function (res) {
        tfDelete.disabled = false;
        tfDelete.textContent = '删除';
        if (!res) return;
        if (res.code !== 0) {
          setTfMsg(res.msg || '删除失败', 'error');
          return;
        }
        const card = document.querySelector('.card[data-id="' + currentTaskId + '"]');
        if (card) card.remove();
        updateCounts();
        toast('已删除', 'ok');
        closeModal();
      })
      .catch(function () {
        tfDelete.disabled = false;
        tfDelete.textContent = '删除';
        setTfMsg('网络异常，删除失败', 'error');
      });
  }

  if (tfForm) {
    tfForm.addEventListener('submit', function (e) {
      e.preventDefault();
      saveTask();
    });
  }

  if (tfDelete) tfDelete.addEventListener('click', removeTask);
  if (document.getElementById('tf-close')) {
    document.getElementById('tf-close').addEventListener('click', closeModal);
  }

  if (modal) {
    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !modal.hidden) closeModal();
    });
  }

  if (tfTitleInput) {
    tfTitleInput.addEventListener('input', function () {
      if (tfTitleField.classList.contains('is-invalid')) tfTitleField.classList.remove('is-invalid');
    });
  }

  /* ---------------- 卡片点击打开编辑 ---------------- */
  document.addEventListener('click', function (e) {
    if (suppressClick) return;
    // 点复选框只做勾选，不弹编辑窗
    if (e.target.closest && e.target.closest('.card-check')) return;
    const card = e.target.closest ? e.target.closest('.card') : null;
    if (!card) return;
    // 批量管理模式下点卡片不弹编辑窗
    const list = card.closest('.list');
    if (list && list.classList.contains('is-batch')) return;
    const id = card.dataset.id;
    if (!id) return;
    openModal(taskFromCard(card));
  });

  /* ---------------- 新建入口 ---------------- */
  document.querySelectorAll('.add-card').forEach(function (btn) {
    btn.addEventListener('click', function () {
      const list = btn.closest('.list');
      openModal(null, list ? list.dataset.status : 'todo');
    });
  });

  const createBtn = document.getElementById('btn-create');
  if (createBtn) {
    createBtn.addEventListener('click', function () {
      showPanel('panel-board');
      openModal(null, 'todo');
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

  /* ---------------- 收件箱快速记录 ---------------- */
  const inboxInput = document.querySelector('.inline-add input');
  if (inboxInput) {
    inboxInput.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const text = inboxInput.value.trim();
      if (!text) return;
      openModal(null, 'todo');
      tfTitleInput.value = text;
      inboxInput.value = '';
    });
  }

  /* ---------------- 协作圈成员浮层 ---------------- */
  const boardMenuBtn = document.getElementById('board-menu-btn');
  const boardPopover = document.getElementById('board-popover');
  const bpMembers = document.getElementById('bp-members');
  const bpCount = document.getElementById('bp-count');
  const bpInvite = document.getElementById('bp-invite');
  const bpCode = document.getElementById('bp-code');
  const bpCopy = document.getElementById('bp-copy');
  const bpAdd = document.getElementById('bp-add');
  const bpAddInput = document.getElementById('bp-add-input');
  const bpMsg = document.getElementById('bp-msg');

  function setBpMsg(text, type) {
    if (!bpMsg) return;
    bpMsg.textContent = text || '';
    bpMsg.className = 'bp-msg' + (type ? ' is-' + type : '');
  }

  function renderBoard(data) {
    if (!bpMembers) return;
    bpCount.textContent = data.members.length + ' 人';
    bpMembers.innerHTML = '';

    data.members.forEach(function (m) {
      const li = document.createElement('li');
      li.className = 'bp-member';

      const av = document.createElement('span');
      av.className = 'bp-avatar';
      av.style.background = m.color;
      av.textContent = m.initial;
      li.appendChild(av);

      const info = document.createElement('div');
      info.className = 'bp-info';
      const name = document.createElement('strong');
      name.textContent = m.label;
      info.appendChild(name);
      const role = document.createElement('span');
      role.className = 'bp-role' + (m.role === 'owner' ? ' is-owner' : '');
      role.textContent = m.role === 'owner' ? '圈主' : '成员';
      info.appendChild(role);
      li.appendChild(info);

      if (data.is_owner && m.role !== 'owner') {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'bp-remove';
        rm.textContent = '移除';
        rm.addEventListener('click', function () { removeMember(m); });
        li.appendChild(rm);
      }

      bpMembers.appendChild(li);
    });

    // 邀请码和添加框只给圈主
    if (bpInvite) bpInvite.hidden = !data.is_owner;
    if (bpAdd) bpAdd.hidden = !data.is_owner;
    if (data.is_owner && bpCode) bpCode.textContent = data.invite_code || '';
  }

  function loadBoard() {
    apiFetch('/api/board')
      .then(function (res) {
        if (!res) return;
        if (res.code !== 0) { setBpMsg(res.msg || '加载失败', 'error'); return; }
        renderBoard(res.data);
      })
      .catch(function () { setBpMsg('网络异常，加载失败', 'error'); });
  }

  function removeMember(m) {
    if (!window.confirm('把 ' + m.label + ' 移出协作圈？他负责的任务会退回未分配。')) return;
    apiFetch('/api/board/members/' + m.id, { method: 'DELETE' })
      .then(function (res) {
        if (!res) return;
        if (res.code !== 0) { setBpMsg(res.msg || '移除失败', 'error'); return; }
        renderBoard(res.data);
        setBpMsg(res.msg, 'ok');
        // 任务负责人被清空了，刷新一次让看板同步
        setTimeout(function () { window.location.reload(); }, 700);
      })
      .catch(function () { setBpMsg('网络异常，移除失败', 'error'); });
  }

  if (boardMenuBtn && boardPopover) {
    boardMenuBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      const willOpen = boardPopover.hidden;
      boardPopover.hidden = !willOpen;
      boardMenuBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        setBpMsg('');
        loadBoard();
      }
    });

    document.addEventListener('click', function (e) {
      if (boardPopover.hidden) return;
      if (boardPopover.contains(e.target) || boardMenuBtn.contains(e.target)) return;
      boardPopover.hidden = true;
      boardMenuBtn.setAttribute('aria-expanded', 'false');
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || boardPopover.hidden) return;
      boardPopover.hidden = true;
      boardMenuBtn.setAttribute('aria-expanded', 'false');
    });
  }

  if (bpAdd) {
    const addBtn = bpAdd.querySelector('button');
    bpAdd.addEventListener('submit', function (e) {
      e.preventDefault();
      const value = bpAddInput ? bpAddInput.value.trim() : '';
      if (!value) { setBpMsg('填一下要加的人，格式 用户名#ID', 'error'); return; }

      addBtn.disabled = true;
      apiFetch('/api/board/members', {
        method: 'POST',
        body: { user_id: value }
      })
        .then(function (res) {
          addBtn.disabled = false;
          if (!res) return;
          if (res.code !== 0) { setBpMsg(res.msg || '添加失败', 'error'); return; }
          bpAddInput.value = '';
          renderBoard(res.data);
          setBpMsg(res.msg, 'ok');
        })
        .catch(function () {
          addBtn.disabled = false;
          setBpMsg('网络异常，添加失败', 'error');
        });
    });
  }

  if (bpCopy) {
    bpCopy.addEventListener('click', function () {
      const code = bpCode ? bpCode.textContent : '';
      if (!code) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code)
          .then(function () { setBpMsg('邀请码已复制', 'ok'); })
          .catch(function () { setBpMsg('复制失败，手动选中复制吧', 'error'); });
      } else {
        setBpMsg('当前浏览器不支持自动复制：' + code, '');
      }
    });
  }

  /* ---------------- 列批量管理（只做批量删除） ---------------- */
  function pickedCards(list) {
    return Array.from(list.querySelectorAll('.card-check:checked')).map(function (cb) {
      return cb.closest('.card');
    });
  }

  function syncBatchBar(list) {
    const bar = list.querySelector('.batch-bar');
    if (!bar) return;
    const picked = pickedCards(list);
    const total = list.querySelectorAll('.cards .card').length;

    bar.querySelector('.batch-count').textContent = '已选 ' + picked.length + ' 项';
    bar.querySelector('.batch-del').disabled = picked.length === 0;
    bar.querySelector('.batch-all').textContent =
      picked.length > 0 && picked.length === total ? '取消全选' : '全选';

    list.querySelectorAll('.card').forEach(function (card) {
      const cb = card.querySelector('.card-check');
      card.classList.toggle('is-picked', !!(cb && cb.checked));
    });
  }

  function enterBatch(list, on) {
    if (!list) return;
    list.classList.toggle('is-batch', on);
    const bar = list.querySelector('.batch-bar');
    if (bar) bar.hidden = !on;
    if (!on) {
      list.querySelectorAll('.card-check').forEach(function (cb) { cb.checked = false; });
    }
    // 批量模式下关掉拖拽
    list.querySelectorAll('.card').forEach(function (card) { card.draggable = !on; });
    syncBatchBar(list);
  }

  document.querySelectorAll('.list-menu').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      const list = btn.closest('.list');
      if (list) enterBatch(list, !list.classList.contains('is-batch'));
    });
  });

  document.querySelectorAll('.list').forEach(function (list) {
    const bar = list.querySelector('.batch-bar');
    if (!bar) return;

    list.addEventListener('change', function (e) {
      if (e.target.classList && e.target.classList.contains('card-check')) syncBatchBar(list);
    });

    bar.querySelector('.batch-all').addEventListener('click', function () {
      const boxes = Array.from(list.querySelectorAll('.card-check'));
      const allOn = boxes.length > 0 && boxes.every(function (cb) { return cb.checked; });
      boxes.forEach(function (cb) { cb.checked = !allOn; });
      syncBatchBar(list);
    });

    bar.querySelector('.batch-cancel').addEventListener('click', function () {
      enterBatch(list, false);
    });

    bar.querySelector('.batch-del').addEventListener('click', function () {
      const cards = pickedCards(list);
      if (!cards.length) return;
      if (!window.confirm('删除选中的 ' + cards.length + ' 个任务？删除后不可恢复。')) return;

      const ids = cards.map(function (c) { return Number(c.dataset.id); });
      const delBtn = bar.querySelector('.batch-del');
      delBtn.disabled = true;

      apiFetch('/api/tasks/batch', {
        method: 'DELETE',
        body: { ids: ids }
      })
        .then(function (res) {
          delBtn.disabled = false;
          if (!res) return;
          if (res.code !== 0) { toast(res.msg || '删除失败', 'error'); return; }

          (res.data.deleted || []).forEach(function (id) {
            const card = document.querySelector('.card[data-id="' + id + '"]');
            if (card) card.remove();
          });
          updateCounts();
          enterBatch(list, false);
          toast(res.msg || '已删除', 'ok');
        })
        .catch(function () {
          delBtn.disabled = false;
          toast('网络异常，删除失败', 'error');
        });
    });
  });

  /* ---------------- 邀请码加入协作圈 ---------------- */
  const joinForm = document.getElementById('join-form');
  if (joinForm) {
    joinForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const input = document.getElementById('join-code');
      const msg = document.getElementById('join-msg');
      const code = input ? input.value.trim() : '';
      if (!code) {
        msg.textContent = '先填邀请码';
        msg.className = 'join-msg is-error';
        return;
      }

      apiFetch('/api/board/join', {
        method: 'POST',
        body: { invite_code: code }
      })
        .then(function (res) {
          if (!res) return;
          if (res.code !== 0) {
            msg.textContent = res.msg || '加入失败';
            msg.className = 'join-msg is-error';
            return;
          }
          msg.textContent = res.msg;
          msg.className = 'join-msg is-ok';
          setTimeout(function () { window.location.reload(); }, 600);
        })
        .catch(function () {
          msg.textContent = '网络异常，加入失败';
          msg.className = 'join-msg is-error';
        });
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
