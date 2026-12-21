"""Check dynamics shaping with independently generated test signals."""
from pathlib import Path
import runpy
import unittest
import numpy as np

shape = runpy.run_path(str(Path(__file__).resolve().parents[2]/'skills/oms-video-recreate/scripts/shape.py'))['shape']


class TestShape(unittest.TestCase):
    def test_dynamics(self):
        t = np.arange(32000)/16000
        audio = .1*np.sin(2*np.pi*120*t)+.1*np.sin(2*np.pi*1600*t)
        rows = [dict(db=-18 if i<10 else -36,bands=[.75,0,.25,0]) for i in range(20)]
        y = shape(audio,16000,rows,1)
        self.assertEqual(len(audio),len(y))
        self.assertLessEqual(np.max(abs(y)),.87)
        self.assertAlmostEqual(20*np.log10(np.std(y[1000:15000])/np.std(y[17000:-1000])),18,delta=.3)
        bands = abs(np.fft.rfft(y[:8000]))**2
        self.assertAlmostEqual(bands[60]/bands[800],3,delta=.1)
        np.testing.assert_allclose(shape(audio,16000,rows,0),audio,atol=1e-10)
        np.testing.assert_array_equal(shape(audio*0,16000,rows,1),audio*0)
        with self.assertRaises(ValueError):
            shape(audio,16000,rows[:3],1)


if __name__=='__main__':
    unittest.main()
