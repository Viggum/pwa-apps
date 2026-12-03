/**
 * The review view (VR-06–VR-08): summary with the difference to the printed total, the
 * rows with what to check, the row editor, discounts, undo. Every change goes through the
 * pure state functions, is recorded for undo and saved at once (C5). Amounts are only
 * ever what the user typed; nothing is recomputed to match the total.
 */
import type { AppStore } from '../../../shared/pwa/app-storage.ts';
import { isPdf } from '../../../shared/receipt-browser/recognition/pdf.ts';
import { releaseCanvas, renderPdfPages } from '../../../shared/receipt-browser/view/pdf-pages.ts';
import { formatCents } from '../../../shared/ui/format.ts';
import {
  addRow,
  deleteGroupDiscount,
  deleteRow,
  resetShares,
  setAllShares,
  setGroupDiscount,
  setPrintedTotal,
  setPurchaseDiscount,
  setShare,
  updateRow,
  type Calculation,
  type CalcRow,
  type Share,
} from '../state/calculation.ts';
import { canUndo, commit, startHistory, undo, type History } from '../state/history.ts';
import { rowIssues, summarize } from '../state/summary.ts';
import { clearCalculation, saveCalculation } from '../storage/calculation-store.ts';
import { byId, element } from './dom.ts';
import { centsInput, parseEuroCents } from './input-parse.ts';
import { groupLine, issueText, nextIssueRow, resultView, rowDetail, rowName, summaryView } from './result-texts.ts';
import { emptyRowForm, parseRowForm, quantityHint, rowFormValues, type RowField, type RowFormValues } from './row-form.ts';

export interface ReviewOptions {
  store: AppStore;
  log: (level: 'info' | 'warn' | 'error', message: string) => void;
  /** After "Tyhjennä laskelma": the calculation and its saved data are gone (VR-17). */
  onCleared: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A small trash can drawn with DOM calls (no markup strings). */
function trashIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3']) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

const TOAST_MS = 6000;

export function createReview({ store, log, onCleared }: ReviewOptions) {
  const ui = {
    sumRows: byId('sum-rows'),
    sumPrinted: byId('sum-printed'),
    sumPrintedButton: byId<HTMLButtonElement>('sum-printed-button'),
    sumDifferenceLine: byId('sum-difference-line'),
    sumDifference: byId('sum-difference'),
    sumNote: byId('sum-note'),
    nextIssue: byId<HTMLButtonElement>('next-issue'),
    undo: byId<HTMLButtonElement>('undo'),
    rowsHeading: byId('rows-heading'),
    rows: byId('review-rows'),
    addRow: byId<HTMLButtonElement>('add-row'),
    discounts: byId('review-discounts'),
    addPurchaseDiscount: byId<HTMLButtonElement>('add-purchase-discount'),
    saved: byId('review-saved'),
    rowDialog: byId<HTMLDialogElement>('row-dialog'),
    rowForm: byId<HTMLFormElement>('row-form'),
    rowTitle: byId('row-title'),
    rowIssue: byId('row-issue'),
    rowType: byId<HTMLSelectElement>('row-type'),
    rowName: byId<HTMLInputElement>('row-name'),
    rowQuantity: byId<HTMLInputElement>('row-quantity'),
    rowUnit: byId<HTMLSelectElement>('row-unit'),
    rowUnitPrice: byId<HTMLInputElement>('row-unit-price'),
    rowDiscount: byId<HTMLInputElement>('row-discount'),
    rowDeposit: byId<HTMLInputElement>('row-deposit'),
    rowTotal: byId<HTMLInputElement>('row-total'),
    rowHint: byId('row-hint'),
    rowCancel: byId<HTMLButtonElement>('row-cancel'),
    rowDelete: byId<HTMLButtonElement>('row-delete'),
    amountDialog: byId<HTMLDialogElement>('amount-dialog'),
    amountForm: byId<HTMLFormElement>('amount-form'),
    amountTitle: byId('amount-title'),
    amountInfo: byId('amount-info'),
    amountLabel: byId('amount-label'),
    amountInput: byId<HTMLInputElement>('amount-input'),
    amountError: byId('amount-error'),
    amountCancel: byId<HTMLButtonElement>('amount-cancel'),
    amountRemove: byId<HTMLButtonElement>('amount-remove'),
    toast: byId('toast'),
    toastText: byId('toast-text'),
    toastUndo: byId<HTMLButtonElement>('toast-undo'),
    showReceipt: byId<HTMLButtonElement>('show-receipt'),
    resultHeadline: byId('result-headline'),
    resultDetail: byId('result-detail'),
    allFull: byId<HTMLButtonElement>('all-full'),
    allHalf: byId<HTMLButtonElement>('all-half'),
    resetShares: byId<HTMLButtonElement>('reset-shares'),
    clearCalculation: byId<HTMLButtonElement>('clear-calculation'),
    receiptDialog: byId<HTMLDialogElement>('receipt-dialog'),
    receiptStatus: byId('receipt-status'),
    receiptPages: byId('receipt-pages'),
    receiptZoom: byId<HTMLButtonElement>('receipt-zoom'),
    receiptClose: byId<HTMLButtonElement>('receipt-close'),
  };

  let history: History | null = null;
  let saved = true;
  /** The calculation shown is the one in storage (false for a receipt typed by hand until its first change). */
  let stored = false;
  /** Row being edited; null when adding a new row. */
  let editingId: string | null = null;
  /** Rows looked at in this "Tarkista seuraava" pass, or null when not in a pass. */
  let pass: Set<string> | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  /** The receipt as chosen, in memory only while the app is open (TS-03); null when not available. */
  let receiptFile: File | null = null;
  let receiptUrl: string | null = null;
  let receiptAbort: AbortController | null = null;

  const present = (): Calculation => history!.present;

  // ---- State changes ----

  function apply(next: Calculation): void {
    history = commit(history!, next);
    persist();
    render();
  }

  function persist(): void {
    stored = true;
    const ok = saveCalculation(store, present());
    if (!ok && saved) log('warn', 'Laskelman tallennus epäonnistui.');
    saved = ok;
  }

  /** Runs a state change; invalid input from a form is reported instead of thrown. */
  function tryApply(change: () => Calculation): boolean {
    try {
      apply(change());
      return true;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      log('warn', `Muutos hylättiin: ${error.message}`);
      return false;
    }
  }

  function undoLast(): void {
    if (history === null || !canUndo(history)) return;
    history = undo(history);
    persist();
    render();
    hideToast();
  }

  // ---- Rendering ----

  function render(): void {
    const calc = present();
    const summary = summarize(calc);
    const view = summaryView(summary);
    ui.sumRows.textContent = view.rows;
    ui.sumPrinted.textContent = view.printed;
    ui.sumDifference.textContent = view.difference;
    ui.sumDifferenceLine.className = `summary-line difference ${view.state}`;
    ui.sumNote.textContent = view.note;

    const issues = summary.rowsWithIssues;
    ui.nextIssue.hidden = issues === 0;
    ui.nextIssue.textContent = `Tarkista seuraava (${issues})`;
    ui.undo.disabled = !canUndo(history!);
    ui.rowsHeading.textContent = `Ostosrivit (${calc.rows.length})`;

    ui.rows.replaceChildren(
      ...(calc.rows.length === 0
        ? [element('li', 'Ei rivejä. Lisää ostokset kuitilta.', 'muted empty')]
        : calc.rows.map((row) => rowItem(row))),
    );

    const discountItems = calc.groupDiscounts.map((group) =>
      tappable(`Ryhmäalennus`, `${formatCents(group.discountCents)} €`, groupLine(calc, group.rowIds), false, () => editGroupDiscount(group.id)),
    );
    if (calc.purchaseDiscountCents !== 0) {
      discountItems.push(
        tappable('Koko ostoksen alennus', `${formatCents(calc.purchaseDiscountCents)} €`, 'jaetaan kaikille riveille, paitsi pullonpalautuksille', false, editPurchaseDiscount),
      );
    }
    ui.discounts.replaceChildren(...(discountItems.length === 0 ? [element('li', 'Ei alennuksia, jotka koskevat useaa riviä.', 'muted empty')] : discountItems));
    ui.addPurchaseDiscount.hidden = calc.purchaseDiscountCents !== 0;

    const result = resultView(summary);
    ui.resultHeadline.textContent = result.headline;
    ui.resultDetail.textContent = result.detail;
    ui.resultHeadline.classList.toggle('problem', summary.split === null);

    ui.saved.textContent = saved
      ? 'Laskelma säilyy tällä laitteella 24 tuntia kuitin lukemisesta. Kuvaa ei tallenneta.'
      : 'Laskelmaa ei voitu tallentaa (tallennustila täynnä?). Se katoaa, jos sovellus suljetaan.';
  }

  function tappable(name: string, amount: string, detail: string, issue: boolean, onTap: () => void): HTMLLIElement {
    const li = element('li', '', issue ? 'issue' : '');
    const button = element('button', '', 'row-button');
    button.type = 'button';
    button.append(element('span', name, 'name'), element('span', amount, 'amount'));
    if (detail !== '') button.append(element('span', detail, 'detail'));
    button.addEventListener('click', onTap);
    li.append(button);
    return li;
  }

  /** A row: the trash toggle (not the friend's), the row itself (tap to edit), the ½ toggle (VR-09). */
  function rowItem(row: CalcRow): HTMLLIElement {
    const li = tappable(rowName(row), `${formatCents(row.totalCents)} €`, rowDetail(row), rowIssues(row).length > 0, () => {
      pass = null;
      openRow(row.id);
    });
    li.dataset.rowId = row.id;
    li.dataset.share = row.share;
    li.classList.add('split-row');
    // On a receipt typed by hand every row is added; the mark only helps on a read one.
    if (row.added && present().source !== 'manual') li.classList.add('added');

    const name = rowName(row);
    const none = element('button', '', 'share-toggle share-none');
    none.type = 'button';
    none.append(trashIcon());
    none.setAttribute('aria-label', `Ei kaverille: ${name}`);
    none.setAttribute('aria-pressed', String(row.share === 'none'));
    none.addEventListener('click', () => toggleShare(row.id, 'none'));

    const half = element('button', '½', 'share-toggle share-half');
    half.type = 'button';
    half.setAttribute('aria-label', `Puoliksi: ${name}`);
    half.setAttribute('aria-pressed', String(row.share === 'half'));
    half.addEventListener('click', () => toggleShare(row.id, 'half'));

    li.prepend(none);
    li.append(half);
    return li;
  }

  /** Turns "none" or "half" on, or back to the default "full" (VR-09); undoable from the toast (VR-12). */
  function toggleShare(id: string, share: Exclude<Share, 'full'>): void {
    const row = present().rows.find((r) => r.id === id);
    if (row === undefined) return;
    const next: Share = row.share === share ? 'full' : share;
    if (!tryApply(() => setShare(present(), id, next))) return;
    if (next === 'none') showToast(`Ei kaverille: ${rowName(row)}`);
    else if (next === 'half') showToast(`Puoliksi: ${rowName(row)}`);
    else hideToast();
  }

  // ---- Toast with undo (VR-12) ----

  function showToast(text: string, undoable = true): void {
    ui.toastText.textContent = text;
    ui.toastUndo.hidden = !undoable;
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, TOAST_MS);
  }

  function hideToast(): void {
    clearTimeout(toastTimer);
    ui.toast.hidden = true;
  }

  // ---- Row editor ----

  const groupedRows = (calc: Calculation): number => calc.groupDiscounts.reduce((n, g) => n + g.rowIds.length, 0);

  function formValues(): RowFormValues {
    return {
      type: ui.rowType.value === 'bottle-return' ? 'bottle-return' : 'item',
      name: ui.rowName.value,
      quantity: ui.rowQuantity.value,
      unit: ui.rowUnit.value === 'kg' ? 'kg' : 'pcs',
      unitPrice: ui.rowUnitPrice.value,
      discount: ui.rowDiscount.value,
      deposit: ui.rowDeposit.value,
      total: ui.rowTotal.value,
    };
  }

  function fillForm(values: RowFormValues): void {
    ui.rowType.value = values.type;
    ui.rowName.value = values.name;
    ui.rowQuantity.value = values.quantity;
    ui.rowUnit.value = values.unit;
    ui.rowUnitPrice.value = values.unitPrice;
    ui.rowDiscount.value = values.discount;
    ui.rowDeposit.value = values.deposit;
    ui.rowTotal.value = values.total;
    showErrors({});
    updateHint();
  }

  function showErrors(errors: Partial<Record<RowField, string>>): void {
    for (const span of ui.rowForm.querySelectorAll<HTMLElement>('[data-error]')) {
      span.textContent = errors[span.dataset.error as RowField] ?? '';
    }
  }

  function updateHint(): void {
    ui.rowHint.textContent = quantityHint(formValues());
  }

  function openRow(id: string | null): void {
    hideToast();
    editingId = id;
    const row = id === null ? null : (present().rows.find((r) => r.id === id) ?? null);
    if (id !== null && row === null) return;
    ui.rowTitle.textContent = row === null ? 'Lisää rivi' : pass !== null ? 'Tarkista rivi' : 'Muokkaa riviä';
    ui.rowIssue.textContent = row === null ? '' : issueText(row);
    ui.rowDelete.hidden = row === null;
    fillForm(row === null ? emptyRowForm() : rowFormValues(row));
    if (!ui.rowDialog.open) ui.rowDialog.showModal();
    if (row === null) ui.rowName.focus();
  }

  function closeRow(): void {
    pass = null;
    if (ui.rowDialog.open) ui.rowDialog.close();
  }

  function saveRow(): void {
    const parsed = parseRowForm(formValues());
    if (!parsed.ok) {
      showErrors(parsed.errors);
      return;
    }
    const id = editingId;
    const groupedBefore = groupedRows(present());
    const ok = tryApply(() => (id === null ? addRow(present(), parsed.fields).calc : updateRow(present(), id, parsed.fields)));
    if (!ok) {
      showErrors({ total: 'Rivin tiedot eivät kelpaa.' });
      return;
    }
    const leftGroup = groupedRows(present()) < groupedBefore;
    if (pass !== null) {
      if (id !== null) pass.add(id);
      const next = nextIssueRow(present(), pass);
      if (next !== null) {
        openRow(next.id);
        return;
      }
      closeRow();
      showToast('Tarkistettavat rivit käyty läpi.', false);
      return;
    }
    closeRow();
    if (leftGroup) showToast('Rivi poistui ryhmäalennuksesta, koska pullonpalautukselle ei jaeta alennusta.');
  }

  ui.rowForm.addEventListener('submit', (event) => {
    event.preventDefault(); // never submitted anywhere
    saveRow();
  });
  ui.rowForm.addEventListener('input', updateHint);
  ui.rowCancel.addEventListener('click', closeRow);
  // Escape or the system back gesture. Not the 'close' event: it arrives later as a task and
  // would end a pass that was started right after the previous editor closed.
  ui.rowDialog.addEventListener('cancel', () => {
    pass = null;
  });
  ui.rowDelete.addEventListener('click', () => {
    const id = editingId;
    if (id === null) return;
    const name = rowName(present().rows.find((r) => r.id === id)!);
    if (!tryApply(() => deleteRow(present(), id))) return;
    closeRow();
    showToast(`Poistettu: ${name}`);
  });

  ui.nextIssue.addEventListener('click', () => {
    pass = new Set();
    const next = nextIssueRow(present(), pass);
    if (next !== null) openRow(next.id);
  });
  ui.addRow.addEventListener('click', () => {
    pass = null;
    openRow(null);
  });
  ui.undo.addEventListener('click', undoLast);
  ui.toastUndo.addEventListener('click', undoLast);

  // ---- The receipt itself (user's decision 3.12.2026, C5) ----

  async function openReceipt(): Promise<void> {
    const file = receiptFile;
    if (file === null) return;
    hideToast();
    ui.receiptPages.replaceChildren();
    ui.receiptPages.classList.remove('zoomed');
    ui.receiptZoom.textContent = 'Suurenna';
    ui.receiptStatus.textContent = '';
    ui.receiptDialog.showModal();
    if (!isPdf(file)) {
      receiptUrl = URL.createObjectURL(file);
      const image = element('img');
      image.alt = 'Kuitin kuva';
      image.addEventListener('error', () => {
        ui.receiptStatus.textContent = 'Kuvaa ei voitu näyttää.';
      });
      image.src = receiptUrl;
      ui.receiptPages.append(image);
      return;
    }
    ui.receiptStatus.textContent = 'Avataan PDF:ää…';
    const controller = new AbortController();
    receiptAbort = controller;
    try {
      // Drawn at 1.5 × the screen width, so "Suurenna" stays readable; capped for the phone's memory.
      const width = Math.min(1600, Math.max(600, ui.receiptPages.clientWidth * (window.devicePixelRatio || 1) * 1.5));
      const { canvases, pageCount } = await renderPdfPages(file, { width, signal: controller.signal });
      if (controller.signal.aborted) {
        for (const canvas of canvases) releaseCanvas(canvas);
        return;
      }
      ui.receiptPages.append(...canvases);
      ui.receiptStatus.textContent = canvases.length < pageCount ? `Näytetään ${canvases.length}/${pageCount} sivua.` : '';
    } catch (error) {
      if (controller.signal.aborted) return;
      ui.receiptStatus.textContent = 'PDF:ää ei voitu näyttää.';
      log('warn', `Kuitin näyttö epäonnistui: ${error instanceof Error ? error.name : String(error)}`);
    }
  }

  /** Frees the picture or canvases as soon as the viewer closes. */
  function releaseReceiptView(): void {
    receiptAbort?.abort();
    receiptAbort = null;
    for (const canvas of ui.receiptPages.querySelectorAll('canvas')) releaseCanvas(canvas);
    ui.receiptPages.replaceChildren();
    if (receiptUrl !== null) URL.revokeObjectURL(receiptUrl);
    receiptUrl = null;
  }

  // ---- Quick actions (VR-10, VR-11) ----

  /** A quick action; a toast (with undo) only when something changed. */
  function quickAction(change: (calc: Calculation) => Calculation, message: string): void {
    const before = present();
    const next = change(before);
    if (next === before) return;
    if (tryApply(() => next)) showToast(message);
  }

  ui.allFull.addEventListener('click', () => quickAction((c) => setAllShares(c, 'full'), 'Kaikki kokonaan kaverille.'));
  ui.allHalf.addEventListener('click', () => quickAction((c) => setAllShares(c, 'half'), 'Kaikki puoliksi.'));
  // Only the choices; corrections and added rows stay (VR-11).
  ui.resetShares.addEventListener('click', () => quickAction(resetShares, 'Valinnat palautettu.'));
  ui.clearCalculation.addEventListener('click', () => {
    if (!confirm('Tyhjennetäänkö laskelma? Rivit, korjaukset ja valinnat poistetaan tältä laitteelta.')) return;
    // A receipt typed by hand and not yet saved leaves the earlier saved calculation alone.
    if (stored) clearCalculation(store);
    log('info', 'Laskelma tyhjennetty.');
    onCleared(); // closes the view, which also drops the undo history (S1 note)
  });

  ui.showReceipt.addEventListener('click', () => void openReceipt());
  ui.receiptClose.addEventListener('click', () => {
    releaseReceiptView(); // at once; the close event below (also Escape) arrives later
    ui.receiptDialog.close();
  });
  ui.receiptDialog.addEventListener('close', releaseReceiptView);
  ui.receiptZoom.addEventListener('click', () => {
    const zoomed = ui.receiptPages.classList.toggle('zoomed');
    ui.receiptZoom.textContent = zoomed ? 'Pienennä' : 'Suurenna';
  });

  // ---- One amount: printed total, purchase discount, group discount ----

  type AmountTarget = { kind: 'printed' } | { kind: 'purchase' } | { kind: 'group'; id: string };
  let amountTarget: AmountTarget | null = null;

  function openAmount(target: AmountTarget): void {
    hideToast();
    amountTarget = target;
    const calc = present();
    const texts =
      target.kind === 'printed'
        ? { title: 'Kuitin loppusumma', info: 'Kuitin YHTEENSÄ-summa. Rivejä ei muuteta sen mukaan; erotus näytetään.', label: 'Loppusumma €', remove: 'Ei tiedossa', value: calc.printedTotalCents }
        : target.kind === 'purchase'
          ? { title: 'Koko ostoksen alennus', info: 'Esim. bonus tai kupongit, jotka koskevat koko ostosta. Jaetaan riveille niiden hintojen suhteessa.', label: 'Alennus €', remove: 'Poista alennus', value: calc.purchaseDiscountCents === 0 ? null : calc.purchaseDiscountCents }
          : {
              title: 'Ryhmäalennus',
              info: `Usean rivin yhteinen alennus, ${groupLine(calc, calc.groupDiscounts.find((g) => g.id === target.id)?.rowIds ?? [])}. Jaetaan näille riveille.`,
              label: 'Alennus €',
              remove: 'Poista alennus',
              value: calc.groupDiscounts.find((g) => g.id === target.id)?.discountCents ?? null,
            };
    ui.amountTitle.textContent = texts.title;
    ui.amountInfo.textContent = texts.info;
    ui.amountLabel.textContent = texts.label;
    ui.amountRemove.textContent = texts.remove;
    ui.amountRemove.hidden = texts.value === null;
    ui.amountInput.value = centsInput(texts.value);
    ui.amountError.textContent = '';
    ui.amountDialog.showModal();
  }

  function editPurchaseDiscount(): void {
    openAmount({ kind: 'purchase' });
  }

  function editGroupDiscount(id: string): void {
    openAmount({ kind: 'group', id });
  }

  /** A discount reduces, whichever sign was typed (as in the row editor); 0 stays 0. */
  const discount = (cents: number): number => (cents === 0 ? 0 : -Math.abs(cents));

  function saveAmount(): void {
    const target = amountTarget;
    if (target === null) return;
    const parsed = parseEuroCents(ui.amountInput.value);
    if (!parsed.ok) {
      ui.amountError.textContent = parsed.error;
      return;
    }
    const cents = parsed.value;
    if (target.kind === 'printed' && cents !== null && cents < 0) {
      ui.amountError.textContent = 'Loppusumma ei voi olla negatiivinen.';
      return;
    }
    const ok = tryApply(() => {
      if (target.kind === 'printed') return setPrintedTotal(present(), cents);
      if (target.kind === 'purchase') return setPurchaseDiscount(present(), discount(cents ?? 0));
      return cents === null || cents === 0 ? deleteGroupDiscount(present(), target.id) : setGroupDiscount(present(), target.id, discount(cents));
    });
    if (!ok) {
      ui.amountError.textContent = 'Summa ei kelpaa.';
      return;
    }
    ui.amountDialog.close();
    if (target.kind === 'group' && !present().groupDiscounts.some((g) => g.id === target.id)) showToast('Alennus poistettu.');
  }

  ui.amountForm.addEventListener('submit', (event) => {
    event.preventDefault();
    saveAmount();
  });
  ui.amountCancel.addEventListener('click', () => ui.amountDialog.close());
  ui.amountRemove.addEventListener('click', () => {
    const target = amountTarget;
    if (target === null) return;
    const ok = tryApply(() =>
      target.kind === 'printed'
        ? setPrintedTotal(present(), null)
        : target.kind === 'purchase'
          ? setPurchaseDiscount(present(), 0)
          : deleteGroupDiscount(present(), target.id),
    );
    if (ok) {
      ui.amountDialog.close();
      if (target.kind !== 'printed') showToast('Alennus poistettu.');
    }
  });
  ui.sumPrintedButton.addEventListener('click', () => openAmount({ kind: 'printed' }));
  ui.addPurchaseDiscount.addEventListener('click', editPurchaseDiscount);

  return {
    /**
     * Shows a calculation with a fresh undo history. A read receipt is saved at once
     * (it replaces the previous one, VR-17); an empty one started by hand only at its
     * first change, so a stray tap does not delete the saved calculation.
     */
    open(calc: Calculation, options: { addRow?: boolean; saveNow?: boolean; file?: File | null } = {}): void {
      history = startHistory(calc);
      receiptFile = options.file ?? null;
      ui.showReceipt.hidden = receiptFile === null;
      saved = true;
      stored = false;
      if (options.saveNow ?? true) persist();
      hideToast();
      render();
      if (options.addRow) openRow(null);
    },
    /** Closes the dialogs and the toast (when leaving the view). */
    close(): void {
      closeRow();
      if (ui.amountDialog.open) ui.amountDialog.close();
      if (ui.receiptDialog.open) ui.receiptDialog.close();
      releaseReceiptView();
      hideToast();
      history = null;
      receiptFile = null;
    },
  };
}
