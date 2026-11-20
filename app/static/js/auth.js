/* ===========================================================
   登录 / 注册 · 前端校验（静态原型，未接后端接口）
   规则：用户名 1-20 字；密码 8 位且必须同时含字母和数字
   =========================================================== */

(function () {
  'use strict';

  const page = document.body.dataset.page;
  const form = document.getElementById('auth-form');
  if (!form) return;

  const usernameEl = document.getElementById('username');
  const passwordEl = document.getElementById('password');
  const password2El = document.getElementById('password2');
  const submitBtn = document.getElementById('submit-btn');
  const formMsg = document.getElementById('form-msg');
  const strength = document.getElementById('pwd-strength');

  const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{8}$/;

  /* ---------------- 校验 ---------------- */
  function setError(input, message) {
    const field = input.closest('.field');
    const box = field.querySelector('.field-error');
    if (message) {
      field.classList.add('is-invalid');
      if (box) box.textContent = message;
    } else {
      field.classList.remove('is-invalid');
      if (box) box.textContent = '';
    }
  }

  function checkUsername() {
    const value = usernameEl.value.trim();
    if (!value) {
      setError(usernameEl, '请输入用户名');
      return false;
    }
    if (value.length > 20) {
      setError(usernameEl, '用户名最多 20 个字符');
      return false;
    }
    if (/\s/.test(value)) {
      setError(usernameEl, '用户名里不能有空格');
      return false;
    }
    setError(usernameEl, '');
    return true;
  }

  function checkPassword() {
    const value = passwordEl.value;
    if (!value) {
      setError(passwordEl, '请输入密码');
      return false;
    }
    if (value.length !== 8) {
      setError(passwordEl, '密码必须是 8 位');
      return false;
    }
    if (!PASSWORD_RULE.test(value)) {
      setError(passwordEl, '密码必须同时包含字母和数字，且只能有字母数字');
      return false;
    }
    setError(passwordEl, '');
    return true;
  }

  function checkPassword2() {
    if (!password2El) return true;
    if (!password2El.value) {
      setError(password2El, '请再输入一次密码');
      return false;
    }
    if (password2El.value !== passwordEl.value) {
      setError(password2El, '两次输入的密码不一致');
      return false;
    }
    setError(password2El, '');
    return true;
  }

  /* ---------------- 密码强度 ---------------- */
  function updateStrength() {
    if (!strength) return;
    const value = passwordEl.value;
    strength.classList.toggle('is-on', value.length > 0);
    strength.classList.remove('lv1', 'lv2', 'lv3');

    if (!value) return;

    let score = 0;
    if (value.length >= 8) score++;
    if (/[A-Za-z]/.test(value) && /\d/.test(value)) score++;
    if (/[A-Z]/.test(value) || /[^A-Za-z0-9]/.test(value)) score++;
    strength.classList.add('lv' + Math.max(1, score));
  }

  /* ---------------- 密码显示切换 ---------------- */
  const toggle = document.getElementById('pwd-toggle');
  if (toggle) {
    toggle.addEventListener('click', function () {
      const showing = passwordEl.type === 'text';
      passwordEl.type = showing ? 'password' : 'text';
      toggle.textContent = showing ? '显示' : '隐藏';
    });
  }

  /* ---------------- 输入时实时清错 ---------------- */
  usernameEl.addEventListener('input', function () {
    if (usernameEl.closest('.field').classList.contains('is-invalid')) setError(usernameEl, '');
    setMessage('');
  });

  passwordEl.addEventListener('input', function () {
    updateStrength();
    if (passwordEl.closest('.field').classList.contains('is-invalid')) setError(passwordEl, '');
    if (password2El && password2El.value) checkPassword2();
    setMessage('');
  });

  if (password2El) {
    password2El.addEventListener('input', function () {
      if (password2El.closest('.field').classList.contains('is-invalid')) setError(password2El, '');
      setMessage('');
    });
  }

  function setMessage(text, type) {
    formMsg.textContent = text || '';
    formMsg.className = 'form-msg' + (type ? ' is-' + type : '');
  }

  /* ---------------- 提交（调后端接口） ---------------- */
  function postJson(url, payload) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().catch(function () { return { code: -1, msg: '服务返回异常' }; });
    });
  }

  function restoreButton(text) {
    submitBtn.disabled = false;
    submitBtn.textContent = text;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();

    const okUsername = checkUsername();
    const okPassword = checkPassword();
    const okPassword2 = page === 'register' ? checkPassword2() : true;

    if (!okUsername || !okPassword || !okPassword2) {
      setMessage('上面几项还需要修改', 'error');
      const firstInvalid = form.querySelector('.field.is-invalid input');
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    const username = usernameEl.value.trim();
    const password = passwordEl.value;
    const isRegister = page === 'register';

    submitBtn.disabled = true;
    submitBtn.textContent = isRegister ? '正在创建…' : '正在登录…';
    setMessage(isRegister ? '正在创建账号…' : '正在登录…');

    postJson(isRegister ? '/api/register' : '/api/login', {
      username: username,
      password: password
    }).then(function (res) {
      if (res.code !== 0) {
        setMessage(res.msg || '操作失败', 'error');
        restoreButton(isRegister ? '注册' : '登录');
        return;
      }

      if (isRegister) {
        showIdModal(res.data.id, res.data.username);
      } else {
        setMessage('登录成功，正在进入看板…', 'ok');
        window.location.href = '/board';
      }
    }).catch(function () {
      setMessage('网络连接失败，请检查服务是否启动', 'error');
      restoreButton(isRegister ? '注册' : '登录');
    });
  });

  /* ---------------- 注册成功：显示后端分配的 4 位 ID ---------------- */
  function showIdModal(id, name) {
    const modal = document.getElementById('id-modal');
    if (!modal) return;
    document.getElementById('new-id').textContent = String(id);
    document.getElementById('new-label').textContent = name + '#' + id;
    modal.hidden = false;
    document.getElementById('modal-ok').focus();
  }

  const modalOk = document.getElementById('modal-ok');
  if (modalOk) {
    modalOk.addEventListener('click', function () {
      window.location.href = '/board';
    });
  }

  document.addEventListener('keydown', function (e) {
    const modal = document.getElementById('id-modal');
    if (e.key === 'Escape' && modal && !modal.hidden) window.location.href = '/board';
  });
})();
