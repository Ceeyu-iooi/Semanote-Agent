"""Offline routing, boundary and offset-cache regression. No model downloads."""
from collections import OrderedDict
import unittest

from dual import Dual


class RoutingTest(unittest.TestCase):
    def test_routing_and_cache(self):
        model = Dual.__new__(Dual)
        model.cache = OrderedDict()
        calls = []

        def names(part):
            calls.append("names")
            if "星海公司" in part:
                start = part.index("星海公司")
                yield start, start + 4, "ORGANIZATION", "hanlp2", None

        model.names = names
        model.window = lambda part: calls.append("base") or []
        model.propose("短" * 80)
        self.assertEqual(calls, ["base"])
        calls.clear()
        text = "甲" * 218 + "星海公司" + "乙" * 20
        first = model.propose(text)
        self.assertEqual(calls, ["names", "names"])
        self.assertEqual([r["start"] for r in first], [218])
        self.assertEqual(model.propose(text), first)
        self.assertEqual(len(calls), 2)
        self.assertNotIn("星海公司", repr(model.cache))
        for i in range(260):
            model.propose(str(i))
        self.assertEqual(len(model.cache), 256)


if __name__ == "__main__":
    unittest.main()
