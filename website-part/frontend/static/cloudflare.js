async function request(path, options) {
  const response = await fetch(`/api/cf/${path}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

customElements.define('cloudflare-zones', class extends HTMLElement {
  connectedCallback() {
    if (this.childElementCount) return;
    this.innerHTML = `<section class="section">
      <h2>連接 Cloudflare 網域</h2>
      <form>
        <div class="form-group">
          <label for="website-select">啟用中嘅網域</label>
          <select id="website-select" disabled required><option value="">請選擇網域</option></select>
        </div>
        <button type="submit" id="connect-btn" class="btn btn-primary" disabled>連接網域</button>
      </form>
      <p role="status">載入網域清單中...</p>
    </section>`;
    const select = this.querySelector('select');
    const button = this.querySelector('button');
    const notice = this.querySelector('[role=status]');
    select.addEventListener('change', () => { button.disabled = !select.value; });
    this.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      if (!button.disabled && select.value) submitZone(select, button, notice);
    });
    loadZones(select, notice);
  }
});

async function loadZones(select, notice) {
  try {
    const zones = await request('zones');
    if (!zones.length) {
      notice.textContent = '冇啟用中嘅網域。';
      return;
    }
    for (const { id, name } of zones) select.add(new Option(name, id));
    select.disabled = false;
    notice.textContent = '';
  } catch (error) {
    notice.textContent = `未能載入網域清單：${error.message}`;
  }
}

async function submitZone(select, button, notice) {
  const { value: zoneId, text: domainName } = select.selectedOptions[0];
  button.disabled = select.disabled = true;
  notice.textContent = '正在提交連接請求...';
  try {
    const result = await request('connect', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ zoneId, domainName }),
    });
    notice.textContent = result.message;
  } catch (error) {
    notice.textContent = `未能提交連接請求：${error.message}`;
  } finally {
    button.disabled = select.disabled = false;
  }
}
