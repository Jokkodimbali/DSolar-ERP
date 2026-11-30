import { Directive, input } from '@angular/core';

@Directive({
  selector: 'input[appNumericInput]',
  host: {
    '(beforeinput)': 'onBeforeInput($event)',
    '(paste)': 'onPaste($event)',
  },
})
export class NumericInputDirective {
  readonly appNumericInput = input(2);

  onBeforeInput(event: InputEvent): void {
    if (event.isComposing || event.inputType.startsWith('delete')) return;
    const inserted = event.data ?? event.dataTransfer?.getData('text');
    if (inserted === null || inserted === undefined) return;
    this.preventInvalidInput(event, inserted);
  }

  onPaste(event: ClipboardEvent): void {
    const inserted = event.clipboardData?.getData('text');
    if (inserted === null || inserted === undefined) return;
    this.preventInvalidInput(event, inserted);
  }

  private preventInvalidInput(event: Event, inserted: string): void {
    const input = event.target as HTMLInputElement;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const nextValue = input.value.slice(0, start) + inserted + input.value.slice(end);
    const decimals = Math.max(0, this.appNumericInput());
    const allowed = decimals === 0 ? /^\d*$/ : new RegExp(`^\\d*(?:[.,]\\d{0,${decimals}})?$`);
    if (!allowed.test(nextValue)) event.preventDefault();
  }
}
