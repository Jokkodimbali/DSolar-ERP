import {
  ChangeDetectionStrategy,
  Component,
  ViewChild,
  input,
  output,
  type AfterViewInit,
  type ElementRef,
  type OnDestroy,
} from '@angular/core';

@Component({
  selector: 'app-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dialog
      class="ui-modal-shell"
      [class.ui-modal-wide]="wide()"
      [class.ui-modal-compact]="compact()"
      [attr.aria-label]="label()"
      (cancel)="requestClose($event)"
      (click)="closeFromBackdrop($event)"
    >
      <button
        class="ui-modal-close"
        type="button"
        aria-label="Fermer la fenêtre"
        title="Fermer"
        (click)="closed.emit()"
      >
        <span aria-hidden="true">×</span>
      </button>
      <ng-content />
    </dialog>
  `,
})
export class ModalComponent implements AfterViewInit, OnDestroy {
  @ViewChild('dialog', { static: true }) private dialog!: ElementRef<HTMLDialogElement>;

  readonly label = input.required<string>();
  readonly wide = input(false);
  readonly compact = input(false);
  readonly closed = output<void>();

  ngAfterViewInit(): void {
    if (!this.dialog.nativeElement.open) this.dialog.nativeElement.showModal();
  }

  ngOnDestroy(): void {
    if (this.dialog.nativeElement.open) this.dialog.nativeElement.close();
  }

  requestClose(event: Event): void {
    event.preventDefault();
    this.closed.emit();
  }

  closeFromBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog.nativeElement) this.closed.emit();
  }
}
