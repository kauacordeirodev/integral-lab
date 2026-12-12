# IntegralLab

Calculadora visual de integrais definidas, direto no navegador. Três ferramentas:

| Ferramenta | O que faz |
| --- | --- |
| **Somas de Riemann** | Esquerda, direita, ponto médio, trapézios e Simpson 1/3. Erro absoluto e relativo, tabela por subdivisão (exporta CSV), comparação entre métodos e gráfico de convergência log‑log com a ordem observada. |
| **Área entre curvas** | Área ∫\|f − g\| dx com as interseções detectadas automaticamente, divisão em regiões, faixas representativas e botão que ajusta os limites às interseções. |
| **Sólidos de revolução** | Discos, arruelas e cascas cilíndricas em 3D, em torno do eixo x, do eixo y, de y = k ou de x = k. O sólido pode ser girado, ampliado, cortado (revolução parcial), fatiado e separado em fatias. |

Também tem tema claro e escuro, teclado matemático para celular e projetor, links que guardam a configuração, exportação em PNG, cópia dos resultados e um modo aula que oculta os valores.

## Como funciona o cálculo

- **Parser próprio** (sem `eval`): aceita `x^2`, `2x`, `xsin(x)`, `|x|`, `e^x`, `sqrt`, `ln`, `pi` e vírgula decimal.
- **Domínio certificado** por aritmética intervalar antes de integrar. Polos, assíntotas e raízes de números negativos são recusados com uma mensagem clara.
- **Referência numérica** por Simpson adaptativo com extrapolação de Richardson (tolerância de 10⁻¹⁰ a 10⁻¹¹). Os exemplos que têm primitiva conhecida usam a fórmula analítica.
- **Forma fechada provável**: quando o resultado é um racional vezes 1, π, π², √2, √3, e ou ln 2 (por exemplo, `32π/3`), ela aparece ao lado do valor.

## Rodar localmente

O site usa módulos ES, por isso precisa de um servidor HTTP (abrir o arquivo com `file://` não funciona):

```bash
python -m http.server 8080
# ou
npx serve .
```

Depois abra http://localhost:8080.

## Testes

```bash
node --test
```

Os testes cobrem o parser, a quadratura, as raízes, o reconhecimento de formas fechadas e os três modelos (Riemann, área e volume), comparando com valores analíticos.

## Publicar no GitHub Pages

1. Envie o repositório para o GitHub.
2. Abra **Settings → Pages → Build and deployment**, escolha **Deploy from a branch**, a branch `main` e a pasta `/ (root)`.
3. O site fica em `https://<usuário>.github.io/integral-lab/`.

Não há etapa de build. O arquivo `.nojekyll` faz o GitHub Pages servir os arquivos sem processamento, e as rotas usam hash (`#/area`), então não é preciso um `404.html`.

## Estrutura

```
index.html            shell único com as quatro telas
css/style.css         sistema visual (tokens claro/escuro, componentes, responsivo)
js/main.js            tema, rotas (#/riemann, #/area, #/volume) e transições
js/core/              matemática, gráfico 2D, utilitários de UI e teclado
js/riemann|area|volume/
  model.js            cálculo puro (testável no Node)
  view.js             interface da ferramenta
js/volume/scene.js    cena 3D (Three.js)
js/home/previews.js   animações dos cartões da tela inicial
vendor/three/         Three.js r187 (licença MIT), incluído no repositório
tests/                testes com node:test
```

Cada ferramenta é carregada só quando é aberta, e o Three.js é baixado apenas na tela de volume.
