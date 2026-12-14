import './loadout.css';
import { attachments, weapons, resolveLoadout } from '../shared/weapon.js';

const stock = 'Stock';
const percent = n => Math.round(n * 100) + '%';
const fields = [
  ['damage', 'Damage', String],
  ['recoilScale', 'Recoil', percent],
  ['spreadDegrees', 'Spread', n => n.toFixed(2) + '°'],
  ['speedScale', 'Move speed', n => (n * 100).toFixed(1) + '%'],
  ['zoom', 'Zoom', n => +n.toFixed(2) + '×'],
  ['aimSeconds', 'Aim time', n => Math.round(n * 1000) + ' ms'],
  ['flashScale', 'Flash', percent],
  ['soundScale', 'Sound¹', percent],
];

export function bindLoadout(id, renderProfile) {
  const key = 'breakline.loadout.' + id;
  const dialog = document.querySelector('#loadout');
  const customize = document.querySelector('#customize');
  const slots = document.querySelector('#slots');
  const stats = document.querySelector('#stats');
  const weaponList = document.querySelector('#weapons');
  const equip = document.querySelector('#equip');
  const budget = document.querySelector('#budget');
  const title = document.querySelector('#shop-title');
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* Storage can be disabled. */ }
  const equipped = resolveLoadout(id, saved);
  let draft;
  let player, round, purchase, order, selectedId;
  let lastPreview;

  function refresh() {
    const { stats: selected, price } = resolveLoadout(selectedId, draft);
    const weapon = weapons[selectedId];
    document.querySelector('#rifle-name').textContent = weapon.name;
    document.querySelector('#specs').textContent = (weapon.automatic ? 'Automatic rifle' : 'Semi-auto pistol') +
      '   /   ' + weapon.rpm + ' RPM   /   ' + weapon.magazine + ' rounds';
    if (lastPreview !== selectedId) {
      renderProfile(selectedId);
      lastPreview = selectedId;
    }
    for (const button of weaponList.children) {
      button.setAttribute('aria-pressed', String(button.value === selectedId));
    }
    equip.disabled = Boolean(order && price > order.budget);
    equip.textContent = order ? (equip.disabled ? 'Over budget' : 'Buy loadout') + '   $' + price : 'Equip loadout';
    for (const choice of slots.querySelectorAll('input')) {
      choice.checked = (draft[choice.name] ?? '') === choice.value;
    }
    stats.replaceChildren();
    for (const [field, label, format] of fields) {
      const row = document.createElement('div');
      const title = document.createElement('dt');
      title.textContent = label;
      const value = document.createElement('dd');
      value.textContent = format(selected[field]);
      if (selected[field] !== weapon[field]) value.className = 'changed';
      row.append(title, value);
      stats.append(row);
    }
  }

  for (const [weapon, item] of Object.entries(weapons)) {
    const button = document.createElement('button');
    button.value = weapon;
    button.textContent = item.name + '   ' + (item.cost ? '$' + item.cost : 'Free');
    button.addEventListener('click', () => {
      selectedId = weapon;
      refresh();
    });
    weaponList.append(button);
  }

  for (const [slot, options] of Object.entries(attachments)) {
    const group = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = slot;
    group.append(legend);
    for (const [value, option] of [['', { name: stock }], ...Object.entries(options)]) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      Object.assign(input, { type: 'radio', name: slot, value });
      input.addEventListener('change', () => {
        draft[slot] = value || null;
        refresh();
      });
      label.append(input, option.name);
      if (value) {
        const price = document.createElement('small');
        price.textContent = '$' + option.cost;
        label.append(price);
      }
      group.append(label);
    }
    slots.append(group);
  }

  customize.disabled = false;
  customize.addEventListener('click', () => {
    order = round?.phase === 'buy' ? { serial: round.serial, budget: player.money + player.paid } : null;
    selectedId = order ? player.weapon : id;
    draft = { ...(order ? player.slots : equipped.slots) };
    title.textContent = order ? 'Buy phase' : 'Loadout';
    budget.textContent = order ? '$' + order.budget + ' available' : '';
    weaponList.hidden = !order;
    refresh();
    dialog.showModal();
  });
  document.querySelector('#dismiss').addEventListener('click', () => dialog.close());
  equip.addEventListener('click', () => {
    if (order) {
      dialog.close();
      purchase({ type: 'buy', serial: order.serial, weapon: selectedId, slots: draft });
      return;
    }
    // Equipping changes only the chosen modifiers. Ammo and timers carry over.
    Object.assign(equipped, resolveLoadout(id, draft));
    try { localStorage.setItem(key, JSON.stringify(equipped.slots)); } catch { /* Session only. */ }
    dialog.close();
  });
  function update(local, match, buy) {
    player = local;
    round = match;
    purchase = buy;
    const shopping = round?.phase === 'buy';
    const label = customize.querySelector('span');
    const text = shopping ? 'Buy' : 'Loadout';
    if (label.textContent !== text) label.textContent = text;
    if (!dialog.open) return;
    if (order && shopping && round.serial === order.serial) {
      const info = '$' + order.budget + ' available   /   ' + round.seconds + 's';
      if (budget.textContent !== info) budget.textContent = info;
    } else if (order || (round && round.phase !== 'warmup')) dialog.close();
  }
  return { equipped, update };
}
