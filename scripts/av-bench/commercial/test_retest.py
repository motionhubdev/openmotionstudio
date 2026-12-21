import unittest
import numpy as np
from retest import events, match


class GateTests(unittest.TestCase):
    def test_tolerance(self):
        self.assertEqual(match([100],[140])['eventF1'],1)
        self.assertEqual(match([100],[141])['eventF1'],0)
        self.assertEqual(match([100,160],[130])['matches'],1)
        self.assertEqual(match([100],[80,120])['matches'],1)
        self.assertIsNone(match([],[])['eventF1'])

    def test_attack(self):
        pcm=np.zeros(16000)
        pcm[3200:3520]=.5
        self.assertEqual(events(pcm),[200])
        self.assertEqual(events(pcm*.0001),[])


if __name__=='__main__':
    unittest.main()
