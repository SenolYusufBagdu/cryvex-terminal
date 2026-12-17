"""BTC sahte fiyatı önümüzdeki 3 saat boyunca ~58.5k-59.5k bandında kalacak şekilde BGD_FAKE_OFFSET seçer."""
import math, time
t0 = time.time()
f = lambda t: 60000 * (1 + 0.06 * math.sin(t / 250000) + 0.012 * math.sin(t / 9000) + 0.004 * math.sin(t / 700))
for off in range(0, 2_000_000, 600):
    if all(58300 <= f(t0 + off + d) <= 59700 for d in range(-3600, 3 * 3600 + 1, 300)): print(off); break
else: print(0)
