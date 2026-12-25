"""Deterministic input cases shared by the stock and JS route observers."""


def cases():
    tests = []

    def add(name, mode, compute, estimate, shape, solid, weights):
        tests.append(dict(name=name, mode=mode, compute=compute, estimate=estimate, shape=shape,
                          region=[-4, -3, 11, 9], cell=[7.3, 5.125], offset=[-1.25, 3.7],
                          solid=solid, weights=weights,
                          probes=[[-5, 0], [-4, -3], [6, 5], [7, 5], [0, 0], [1, 1], [-1, 2], [2, -1]],
                          queries=[
                              [-4, -3, 6, 5, False], [6, 5, -4, -3, False],
                              [-3, 1, 5, 1, False], [1, -3, 1, 5, True],
                              [-4, -3, -4, -3, False], [0, 0, 0, 0, True],
                              [0, 0, 6, 5, True], [-4, -3, 0, 0, False],
                              [-4, -3, 0, 0, True], [4, 3, -3, -2, True],
                              [-1, 2, 1, 1, True], [-3, 1, 5, 1, False],
                          ]))

    for mode in range(4):
        add('tie-' + str(mode), mode, 1, 1, 0, [[0, 0, 3, 3, True]], [])
        add('barrier-' + str(mode), mode, 0, 0, 1, [[0, -12, 1, 29, True]], [])
        add('blocked-corner-' + str(mode), mode, 3, 3, 2,
            [[-3, -3, 1, 1, True], [-4, -2, 1, 1, True]], [])
        add('edge-' + str(mode), mode, 2, 0, 0, [[-7, 0, 12, 3, True], [-1, 0, 2, 3, False]],
            [[-10, -10, 11, 20, 2.25], [0, 0, 2, 1, 0], [5, 2, 7, 7, 0.75]])

    # Every combination of the four neighbor modes and the two independent
    # heuristic selectors. The sequence is fixed across Python versions.
    seed = 0x417354
    for mode in range(4):
        for compute in range(4):
            for estimate in range(4):
                solid = []
                weights = []
                for y in range(-3, 6):
                    for x in range(-4, 7):
                        seed = (1664525 * seed + 1013904223) & 0xffffffff
                        value = seed >> 24
                        if (x, y) in ((-4, -3), (6, 5), (-3, 1), (5, 1)):
                            continue
                        if value < 45:
                            solid.append([x, y, 1, 1, True])
                        elif value < 90:
                            weights.append([x, y, 1, 1, (0, 0.3, 0.75, 1.8, 3.2)[value % 5]])
                add(f'field-{mode}-{compute}-{estimate}', mode, compute, estimate,
                    (mode + compute + estimate) % 3, solid, weights)
    return tests
