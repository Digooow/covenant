import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { readFixedRegionSwitch } from './app/core/engine-ports/fixed-region-switch.util';

// Antes das rotas: entrar na conta troca o endereço e apagaria o `?regiao=fixa`.
readFixedRegionSwitch();

bootstrapApplication(App, appConfig).catch((err) => console.error(err));
