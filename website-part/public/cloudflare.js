const select = document.querySelector('#website-select');
const button = document.querySelector('#connect-btn');
const notice = document.querySelector('#zone-status');

async function request(path, options) {
  const response = await fetch(`/api/cf/${path}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

async function loadZones() {
  try {
    const zones = await request('zones');
    if (!zones.length) {
      notice.textContent = '冇啟用中嘅網域。';
      return;
    }
    select.add(new Option('請選擇網域', ''));
    for (const { id, name } of zones) select.add(new Option(name, id));
    select.disabled = false;
    notice.textContent = '';
  } catch (error) {
    notice.textContent = `未能載入網域清單：${error.message}`;
  }
}

select.addEventListener('change', () => { button.disabled = !select.value; });
document.querySelector('#zone-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled || !select.value) return;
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
});

loadZones();
