# Boxy Markdown guide

This page shows everything the Markdown viewer understands. Switch to **Source** above to see how each part is written, or to **Edit** to try it yourself.

::toc

## Everything GitHub shows

Boxy reads standard Markdown the way GitHub does, so a README looks the same here as it does there.

- **Bold**, _italic_, ~~struck out~~, `inline code` and [links](https://github.com)
- Lists, numbered lists and checklists
- Tables, footnotes[^1], emoji shortcodes :tada: and keyboard keys like <kbd>Ctrl</kbd> + <kbd>S</kbd>
- Headings get an outline beside the document on wide screens

1. First step
2. Second step
   - [x] Done
   - [ ] Still to do

| Fruit  | Colour | Price |
| :----- | :----: | ----: |
| Apple  |  Red   | $1.20 |
| Banana | Yellow | $0.50 |
| Grape  | Purple | $3.00 |

> A plain quote looks like this.

### Callouts

> [!NOTE]
> Useful information, even when skimming.

> [!TIP]
> Helpful advice for doing things better.

> [!IMPORTANT]
> Key information needed to succeed.

> [!WARNING]
> Urgent information that needs attention.

> [!CAUTION]
> Advises about risks or negative outcomes.

### Code

```js
// Code is coloured by language
function greet(name) {
  return `Hello, ${name}!`
}
```

```diff
- old line
+ new line
```

### Maths

The famous one is $E = mc^2$. Blocks work too:

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

### Diagrams

```mermaid
flowchart LR
  A[Open a .md file] --> B{Boxy Markdown?}
  B -- Yes --> C[Colours and boxes]
  B -- No --> D[Looks like GitHub]
```

<details>
<summary>Click to open a hidden section</summary>

Folded sections use the HTML `<details>` tag, as on GitHub.

</details>

## What Boxy adds

These extras work in Boxy. Elsewhere (GitHub, VS Code, Notepad) they show as plain text, so files stay readable everywhere.

### Coloured text

Write the colour name, then the text in square brackets:

:red[Red] · :orange[Orange] · :yellow[Yellow] · :green[Green] · :teal[Teal] · :blue[Blue] · :purple[Purple] · :pink[Pink] · :gray[Gray]

Any exact colour works with `:color[text]{#ff6a00}`: :color[like this orange]{#ff6a00}. Colours mix with other formatting: :blue[**bold blue**] and _:green[italic green]_.

### Highlights

Put text between double equals signs to ==highlight it==. For another colour, use `:mark[text]{green}`: :mark[green]{green}, :mark[pink]{pink}, :mark[blue]{blue}.

### Badges

`:badge[Stable]{green}` makes a label: :badge[Stable]{green} :badge[Beta]{orange} :badge[Deprecated]{red} :badge[v2.1]{blue} :badge[Draft]

### Progress bars

`:progress[Launch 70%]{green}` shows how far along something is:

- Design :progress[100%]{teal}
- Build :progress[Build 65%]{blue}
- Testing :progress{value=20 orange}

### Coloured boxes

<!-- prettier-ignore -->
```markdown
:::box[Shopping list]{green}
- Milk
- Bread
:::
```

:::box[Shopping list]{green}

- Milk
- Bread

:::

:::box{purple}
A box without a title. Any colour name works.
:::

### More callouts

Boxy adds **Success**, **Question** and **Example**, and lets you give any callout its own title after the type:

> [!SUCCESS]
> Everything worked.

> [!QUESTION] Did you know?
> You can write your own title on the first line.

> [!EXAMPLE]
> Try changing this text in the Edit view.

The `:::note` style from Docusaurus and VitePress works as well:

:::warning[Back up first]
This changes files on your computer.
:::

### Colour swatches

Colour codes in backticks get a small swatch, like `#0969da`, `#e85d04` and `rgb(130, 80, 223)`.

### Table of contents

Put `::toc` on a line by itself to list the headings there, like the one at the top of this guide.

### Page accent

Front matter at the top of a file can set the colour of links and heading lines:

```yaml
---
title: My notes
accent: purple
---
```

## Quick reference

| You write                     | You get                |
| ----------------------------- | ---------------------- |
| `:red[text]`                  | :red[text]             |
| `:color[text]{#ff6a00}`       | :color[text]{#ff6a00}  |
| `==text==`                    | ==text==               |
| `:mark[text]{blue}`           | :mark[text]{blue}      |
| `:badge[New]{green}`          | :badge[New]{green}     |
| `:progress[40%]{orange}`      | :progress[40%]{orange} |
| `:kbd[Ctrl]`                  | :kbd[Ctrl]             |
| `> [!SUCCESS]`                | A Success callout      |
| `:::box[Title]{teal}` … `:::` | A coloured box         |
| `::toc`                       | A list of headings     |

Colours: red, orange, yellow, green, teal, blue, purple, pink, gray, or any `#hex` code.

[^1]: Footnotes collect at the bottom of the page.
