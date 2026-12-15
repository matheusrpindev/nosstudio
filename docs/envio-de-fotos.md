# Envio de fotos — diagnóstico e correção (dezembro de 2026)

Registro pedido no briefing de 14/12/2026, item "Identificar a causa". Vale para todo campo de imagem do painel
(banners, portfólio, serviços, rodapé), que usam o mesmo componente (`src/components/ui/media-fields.tsx`).

## Por que algumas fotos não subiam

| Caso | O que acontecia | Causa |
| --- | --- | --- |
| Foto de câmera em JPG de alta qualidade | "Imagem grande demais (máximo de 15 MB)" | Limite **do próprio sistema**, baixo demais: um JPG de 24 MP em qualidade alta passa de 15 MB. Não era limite da hospedagem. |
| Foto de iPhone em HEIC | O seletor nem deixava escolher; arrastando, "Formato de imagem não aceito" | O sistema não aceitava HEIC, e a biblioteca de imagens do servidor (sharp) não abre esse formato. |
| Foto acima de 80 megapixels | "Não foi possível ler esta imagem. O arquivo pode estar corrompido" | Mensagem errada: o arquivo estava íntegro, só passava do limite de pixels. |
| Qualquer envio, até 07/12 | "Não foi possível salvar o arquivo" | Defeito na gravação no armazenamento (erro 411), corrigido em 07/12. |

Limites comparados:

- **Formulário (painel):** 15 MB, conferido no navegador. Era o que barrava.
- **Hospedagem (Netlify):** não se aplica às fotos. O arquivo vai do navegador direto para o armazenamento (R2),
  sem passar pelo corpo da função, que é onde o Netlify limita o tamanho.
- **Processamento (servidor):** uma foto de 61 MP (31 MB) leva cerca de 1 s e 160 MB de memória; HEIC de 48 MP,
  cerca de 3 s e 460 MB. Medido localmente; a função do Netlify tem 1024 MB e 60 s segundo a documentação deles.

## O que mudou

1. **Limite de 40 MB** por imagem (80 megapixels, 12.000 px por lado), igual no painel e no servidor.
2. **HEIC aceito.** O servidor converte com um decodificador próprio (`heic-decode`/libheif em WebAssembly,
   carregado só quando chega um HEIC). A rotação gravada pela câmera é respeitada.
3. **Redução antes do envio** (`src/components/ui/prepare-image.ts`): foto em JPG ou HEIC é reduzida no navegador
   para no máximo 4096 px. Arte em PNG/WebP só é tocada se passar de 4096 px, e sem virar JPG (não borra texto nem
   perde transparência). Se o navegador não conseguir, o original sobe e o servidor faz o trabalho.
4. **Mensagens que dizem o motivo e o que fazer**, e **Tentar de novo** por arquivo: na galeria, só o que falhou é
   repetido; os concluídos ficam.
5. A imagem anterior continua publicada até o formulário ser salvo (já era assim; conferido).

O site continua guardando só a cópia de exibição (WebP, até 2560 px). Originais de entrega ficam no Drive.

## Como foi testado

Painel num navegador de verdade (Chromium), contra um armazenamento simulado tão rigoroso quanto o R2:

| Arquivo | Tamanho | Subiu com | Resultado |
| --- | --- | --- | --- |
| Câmera 24 MP, JPG | 15,9 MB | 4,4 MB | OK, 2560×1707 |
| Câmera 45 MP, JPG | 30,0 MB | 2,9 MB | OK, 2560×1707 |
| Câmera 61 MP, JPG | 31,2 MB | 3,1 MB | OK, 2560×1707 |
| Câmera 102 MP, JPG | 27,7 MB | 1,8 MB | OK, 2560×1920 |
| iPhone vertical, JPG | 4,2 MB | 3,8 MB | OK, 1920×2560 (em pé) |
| iPhone vertical, HEIC | 7,5 MB | 7,5 MB | OK, 1920×2560 (em pé) |
| iPhone 48 MP, HEIC | 14,8 MB | 14,8 MB | OK, 2560×1920 |
| HEIC real (amostra pública) | 2,9 MB | 2,9 MB | OK, 2560×1919 |
| PNG transparente pequeno | < 0,1 MB | igual | OK, transparência mantida |
| PNG transparente 6000×4000 | 29,1 MB | 13,2 MB | OK, transparência mantida |
| Lote de 3 na galeria, 1 com falha simulada | — | — | 2 ficaram, a falha apareceu com o motivo, "Tentar de novo" completou as 3 |

**Não testado:** iPhone e Android reais, Safari, e HEIC saído direto de um iPhone (as amostras de câmera e iPhone
foram geradas por programa; as HEIC reais vieram de repositórios públicos). No Safari, a redução no navegador
segue outro caminho de código que só pode ser conferido no aparelho.

## Enquadramento (briefing de 14/12, item 03)

Cada imagem guarda, além do arquivo, um enquadramento por aparelho: posição (0 a 100 em cada eixo) e ampliação (1× a
3×), em `media.framing`. O painel edita pelo botão **Enquadrar** do campo de imagem, com uma prévia de computador e
outra de celular; o site aplica com CSS (`object-position` + `scale`), sem gerar outro arquivo. Trocar a foto não
mexe em título, texto, ordem ou link (o formulário guarda só o id da imagem).

Testado no Chromium com o servidor local: em um serviço (arrastar, ampliar, setas do teclado, salvar; a página
pública mostrou `2% 45,5%` com 1,5× no computador e `30% 47%` com 2× no celular) e em um banner com imagem de fundo
(prévias 12:5 e 4:5; a prévia do painel alternou entre os dois enquadramentos). **Não testado:** toque em celular
real e Safari. As galerias (várias fotos) ainda não têm enquadramento por foto.
