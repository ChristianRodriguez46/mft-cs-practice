# Python translation of the S1-Q01 pseudocode: "for i <- 4 downto 1" runs i = 4, 3, 2, 1.
s = 0
for i in range(4, 0, -1):
    s = s * 2 + i
print(s)
