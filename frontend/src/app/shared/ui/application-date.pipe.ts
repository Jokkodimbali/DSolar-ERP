import { DatePipe } from '@angular/common';
import { LOCALE_ID, Pipe, inject } from '@angular/core';
import { ApplicationPreferencesService } from '../../features/settings/application/application-preferences.service';

@Pipe({ name: 'appDate', standalone: true, pure: false })
export class ApplicationDatePipe {
  private readonly locale = inject(LOCALE_ID);
  private readonly preferences = inject(ApplicationPreferencesService);

  transform(value: string | number | Date | null | undefined, format = 'mediumDate'): string | null {
    return new DatePipe(this.locale).transform(value, format, this.preferences.timeZone());
  }
}
