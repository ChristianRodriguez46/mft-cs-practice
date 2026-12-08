# The S1-Q22 code, unchanged.
def add_a(lst):
    lst.append(1)

def add_b(lst):
    lst = lst + [2]

def add_c(lst):
    lst += [3]

data = [0]
add_a(data)
add_b(data)
add_c(data)
print(*data)
