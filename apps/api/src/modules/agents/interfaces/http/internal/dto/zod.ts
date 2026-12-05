// Zod usado pelos DTOs da API interna, com mensagens em português (a interface
// web mostra as mensagens ao lado dos campos).
import { z } from 'zod';

z.config(z.locales.ptBR());

export { z };
