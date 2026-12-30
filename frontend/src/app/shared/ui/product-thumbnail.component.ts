import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { ProductPhotoCacheService } from './product-photo-cache.service';
import { ModalComponent } from './modal.component';
import { UiIconComponent } from './ui-icon.component';

@Component({
  selector: 'app-product-thumbnail',
  imports: [ModalComponent, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span #thumbnail class="stock-product-icon">
      @if (url(); as photo) {
        @if (previewable()) {
          <button
            class="stock-product-image-trigger"
            type="button"
            [attr.aria-label]="'Agrandir la photo de ' + previewLabel()"
            [title]="'Agrandir la photo de ' + previewLabel()"
            (click)="previewOpen.set(true)"
          >
            <img [src]="photo" alt="" loading="lazy" (error)="url.set(null); previewOpen.set(false)" />
          </button>
        } @else {
          <img [src]="photo" alt="" loading="lazy" (error)="url.set(null)" />
        }
      } @else {
        <app-ui-icon name="box" />
      }
    </span>
    @if (previewOpen() && url(); as photo) {
      <app-modal [label]="'Photo de ' + previewLabel()" (closed)="previewOpen.set(false)">
        <div class="stock-product-photo-preview">
          <img [src]="photo" [alt]="previewLabel()" />
        </div>
      </app-modal>
    }
  `,
  styleUrl: './product-thumbnail.component.css',
})
export class ProductThumbnailComponent {
  private readonly photos = inject(ProductPhotoCacheService);
  readonly productId = input.required<string>();
  readonly revision = input(0);
  readonly previewable = input(false);
  readonly previewLabel = input('ce produit');
  readonly url = signal<string | null>(null);
  readonly previewOpen = signal(false);
  readonly nearViewport = signal(false);
  private readonly thumbnail = viewChild<ElementRef<HTMLElement>>('thumbnail');

  constructor() {
    effect((cleanup) => {
      const element = this.thumbnail()?.nativeElement;
      if (!element) return;
      if (typeof IntersectionObserver === 'undefined') {
        this.nearViewport.set(true);
        return;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            this.nearViewport.set(true);
            observer.disconnect();
          }
        },
        { rootMargin: '120px' },
      );
      observer.observe(element);
      cleanup(() => observer.disconnect());
    });

    effect((cleanup) => {
      const id = this.productId();
      const revision = this.revision();
      if (!this.nearViewport()) return;
      this.url.set(null);
      let objectUrl: string | null = null;
      const subscription = this.photos.load(id, revision).subscribe((blob) => {
        if (!blob) return;
        objectUrl = URL.createObjectURL(blob);
        this.url.set(objectUrl);
      });
      cleanup(() => {
        subscription.unsubscribe();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      });
    });
  }
}
