# Math samples

This document exercises KaTeX rendering with inline and block formulas.

## Inline formulas

The Pythagorean theorem states that $a^2 + b^2 = c^2$ for a right triangle.

Euler's identity links five constants: $e^{i\pi} + 1 = 0$.

A fraction inline: $\frac{1}{2} + \frac{1}{3} = \frac{5}{6}$.

Greek letters inline: $\alpha$, $\beta$, $\gamma$, $\delta$, $\epsilon$, $\theta$, $\lambda$, $\mu$, $\pi$, $\sigma$, $\omega$, $\Omega$.

The area of a circle is $A = \pi r^2$, and its circumference is $C = 2\pi r$.

Square root and nth root: $\sqrt{x}$ and $\sqrt[3]{x}$.

## Block formulas

### Fractions

$$
\frac{\partial f}{\partial x} = \lim_{h \to 0} \frac{f(x+h) - f(x)}{h}
$$

### Integrals

$$
\int_{-\infty}^{\infty} e^{-t^{2}}\,dt = \sqrt{\pi}
$$

$$
\oint_{C} \mathbf{F} \cdot d\mathbf{r} = \iint_{S} (\nabla \times \mathbf{F}) \cdot d\mathbf{S}
$$

### Sums and products

$$
\sum_{n=0}^{\infty} \frac{x^n}{n!} = e^x
$$

$$
\prod_{i=1}^{n} i = n!
$$

### Matrices

$$
A = \begin{pmatrix}
1 & 2 & 3 \\
4 & 5 & 6 \\
7 & 8 & 9
\end{pmatrix}
$$

$$
\det \begin{bmatrix} a & b \\ c & d \end{bmatrix} = ad - bc
$$

### Aligned equations

$$
\begin{aligned}
(a + b)^2 &= a^2 + 2ab + b^2 \\
(a - b)^2 &= a^2 - 2ab + b^2 \\
(a + b)(a - b) &= a^2 - b^2
\end{aligned}
$$

### Limits and series

$$
\lim_{n \to \infty} \left(1 + \frac{1}{n}\right)^n = e
$$

$$
\zeta(s) = \sum_{n=1}^{\infty} \frac{1}{n^s}, \quad \Re(s) > 1
$$

### Greek letters in block

$$
\Gamma(z) = \int_0^\infty t^{z-1} e^{-t}\,dt, \qquad \Delta \theta = \theta_2 - \theta_1
$$

### Normal distribution

$$
f(x \mid \mu, \sigma^2) = \frac{1}{\sigma\sqrt{2\pi}} \exp\left(-\frac{(x-\mu)^2}{2\sigma^2}\right)
$$

## Dollar amounts are not math

It costs $5 and $10 to ship the parcel, so the total is $15.

Prices such as $3.99 per month and $49 per year must stay plain text.

A single dollar sign like $ on its own should not start a formula.

Currency in a table:

| Plan | Price |
|------|-------|
| Basic | $5 |
| Pro | $10 |

## Invalid formula

This block is deliberately invalid and should show an error message instead of crashing the renderer:

$$\frac{1}{$$

The inline version is also invalid: $\frac{1$ and the rest of the paragraph must still render.
