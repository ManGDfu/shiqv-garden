import './compact-cards.css';

/** Adapt the existing modal nodes, retaining their click handlers and form values. */
export function decorateCompactModal(dialog: HTMLElement, body: HTMLElement): () => void {
  if (dialog.classList.contains('art-designed-dialog') || dialog.classList.contains('art-scene-dialog') || dialog.classList.contains('craft-dialog') || dialog.classList.contains('practice-dialog') || body.querySelector('.cf-root,.pr-root')) return () => {};
  const mode = body.querySelector('.result-art') ? 'result'
    : body.querySelector('.room-image,.exploration-image') ? 'room'
    : body.querySelector('.program-grid') ? 'program'
    : body.querySelector('.settlement-heading') ? 'settlement'
    : body.querySelector('.theme-grid') ? 'theme'
    : body.querySelector('.practice-result') ? 'practice-result'
    : body.querySelector('.shop-grid') ? 'shop'
    : body.querySelector('.watch-stage') ? 'watch'
    : body.querySelector('.role-choices,.dialogue-person') ? 'handover'
    : body.querySelector('.pause-message') ? 'pause' : null;
  if (!mode) return () => {};
  const original = Array.from(body.childNodes), cleanups: (() => void)[] = [];
  const addClass = (element: HTMLElement, ...names: string[]) => {
    const added = names.filter(name => !element.classList.contains(name));
    element.classList.add(...added);cleanups.push(() => element.classList.remove(...added));
  };
  const make = (className: string) => { const el = document.createElement('div');el.className = className;return el; };
  const remember = (element: HTMLElement) => { const children = Array.from(element.childNodes);cleanups.push(() => element.replaceChildren(...children)); };
  const hide = (element: HTMLElement, hidden: boolean) => { element.hidden = hidden; };
  addClass(dialog, 'compact-card-dialog', `cc-dialog-${mode}`);
  addClass(body, 'compact-card-body', `cc-${mode}`);

  /** Pagination is explicit: every original card remains reachable, never clipped. */
  const paginate = (grid: HTMLElement, size: () => number, label: string) => {
    const cards = Array.from(grid.children).filter((el): el is HTMLElement => el instanceof HTMLElement);
    const previousHidden = cards.map(card => card.hidden);
    const pager = document.createElement('nav');pager.className = 'cc-pager';pager.setAttribute('aria-label', label);
    const previous = document.createElement('button'), next = document.createElement('button'), status = document.createElement('span');
    previous.type = next.type = 'button';previous.className = next.className = 'button';
    previous.textContent = '上一页';next.textContent = '下一页';status.setAttribute('aria-live', 'polite');
    pager.append(previous, status, next);grid.after(pager);
    let page = 0, count = Math.max(1, size());
    const draw = () => {
      count = Math.max(1, size());const pages = Math.ceil(cards.length / count);page = Math.min(page, Math.max(0, pages - 1));
      cards.forEach((card, index) => hide(card, index < page * count || index >= (page + 1) * count));
      pager.hidden = pages <= 1;previous.disabled = page === 0;next.disabled = page >= pages - 1;
      status.textContent = `${page + 1} / ${pages} 页 · 共 ${cards.length} ${label === '活动小记' ? '条' : '项'}`;
      grid.style.setProperty('--cc-page-size', String(Math.min(count, cards.length)));
    };
    const turn = (offset: number) => { page += offset;draw(); };
    previous.addEventListener('click', () => turn(-1));next.addEventListener('click', () => turn(1));
    window.addEventListener('resize', draw);draw();
    cleanups.push(() => {window.removeEventListener('resize', draw);cards.forEach((card, i) => hide(card, previousHidden[i]));grid.style.removeProperty('--cc-page-size');pager.remove();});
  };
  const split = (visual: HTMLElement, rest: Node[]) => {
    const layout = make('cc-split'), details = make('cc-details');details.append(...rest);layout.append(visual, details);body.replaceChildren(layout);return details;
  };

  if (mode === 'handover' && body.querySelector('.dialogue-person')) {
    const dialogue=body.querySelector<HTMLElement>('.dialogue-person')!, portrait=dialogue.querySelector<HTMLImageElement>(':scope > img')!,copy=dialogue.querySelector<HTMLElement>(':scope > div')!;
    remember(dialogue);addClass(portrait,'cc-handover-portrait');addClass(copy,'cc-introduction');
    split(portrait,[copy,...original.filter(node=>node!==dialogue)]);
  } else if (mode === 'result' || mode === 'room' || mode === 'watch' || mode === 'handover' || mode === 'pause') {
    const visual = body.querySelector<HTMLElement>(mode === 'result' ? '.result-art' : mode === 'room' ? '.room-image,.exploration-image' : mode === 'watch' ? '.watch-stage' : mode === 'handover' ? '.role-choices' : '.pause-message')!;
    split(visual, original.filter(node => node !== visual));
  } else if (mode === 'program') {
    const grid = body.querySelector<HTMLElement>('.program-grid')!;
    for (const card of grid.querySelectorAll<HTMLElement>('.program-card')) {
      remember(card);const image = card.querySelector('.actor-image'), copy = make('cc-card-copy'), actions = make('cc-card-actions');
      for (const child of Array.from(card.childNodes)) {if (child === image) continue;if (child instanceof HTMLButtonElement) actions.append(child);else copy.append(child);}
      copy.append(actions);card.append(copy);
    }
    paginate(grid, () => window.innerHeight <= 520 || window.innerWidth < 760 ? 1 : 2, '节目');
  } else if (mode === 'shop') {
    const grid = body.querySelector<HTMLElement>('.shop-grid')!;
    for (const card of grid.querySelectorAll<HTMLElement>('.shop-card')) {
      remember(card);const visual = card.querySelector('.work-art,.option-symbol'), copy = make('cc-card-copy');
      for (const child of Array.from(card.childNodes)) if (child !== visual) copy.append(child);
      card.append(copy);
    }
    paginate(grid, () => window.innerHeight <= 520 || window.innerWidth < 600 ? 1 : window.innerWidth < 900 ? 2 : 3, '商品');
  } else if (mode === 'theme') {
    const grid = body.querySelector<HTMLElement>('.theme-grid')!, cards = Array.from(grid.querySelectorAll<HTMLButtonElement>('.theme-card'));
    const tabs = document.createElement('nav');tabs.className = 'cc-theme-tabs';tabs.setAttribute('aria-label', '开门主题');
    const previousHidden = cards.map(card => card.hidden), tabButtons: HTMLButtonElement[] = [];
    const choose = (index: number) => {
      cards.forEach((card, i) => hide(card, i !== index));
      tabButtons.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)));
    };
    cards.forEach((card, index) => {
      const tab = document.createElement('button');tab.type = 'button';tab.className = 'button';tab.textContent = card.querySelector('strong')?.textContent ?? `主题 ${index + 1}`;
      tab.addEventListener('click', () => {choose(index);card.click();});tabs.append(tab);tabButtons.push(tab);
    });
    choose(Math.max(0, cards.findIndex(card => card.classList.contains('selected'))));
    const selection = make('cc-theme-selection');selection.append(tabs, grid);
    const intro = original.find(node => node instanceof HTMLElement && node.classList.contains('intro-copy'));
    const layout = make('cc-theme-layout'), details = make('cc-details'), guidance = make('cc-theme-guidance');
    for (const child of original.filter(node => node !== grid && node !== intro)) {
      if (child instanceof HTMLElement && child.matches('.requirements,.reward-note,.theme-note')) {
        if (child.matches('.requirements') && child.children.length > 3) {
          remember(child);const items = Array.from(child.children);
          for (let i = 0; i < items.length; i += 3) {const group = document.createElement('ul');group.className = child.className;group.append(...items.slice(i, i + 3));guidance.append(group);}
        } else guidance.append(child);
      } else details.append(child);
    }
    const action = details.querySelector(':scope > button');details.insertBefore(guidance, action);
    paginate(guidance, () => 1, '开门说明');layout.append(selection, details);
    body.replaceChildren(...(intro ? [intro] : []), layout);
    cleanups.push(() => cards.forEach((card, i) => hide(card, previousHidden[i])));
  } else if (mode === 'settlement') {
    const heading = body.querySelector<HTMLElement>('.settlement-heading')!, income = body.querySelector<HTMLElement>('.income-list')!;
    const summary = make('cc-settlement-summary');summary.append(heading, income);
    const details = make('cc-details'), notes = make('cc-settlement-notes'), actions = make('cc-settlement-actions');
    for (const child of original) {
      if (child === heading || child === income) continue;
      if (child instanceof HTMLButtonElement) actions.append(child);else notes.append(child);
    }
    details.append(notes, actions);const layout = make('cc-split');layout.append(summary, details);body.replaceChildren(layout);
    paginate(notes, () => 1, '活动小记');
  }
  let disposed = false;
  return () => {if (disposed) return;disposed = true;for (const cleanup of cleanups.reverse()) cleanup();body.replaceChildren(...original);};
}
