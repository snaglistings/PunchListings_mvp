import unittest
from types import SimpleNamespace
from unittest.mock import patch
from payment_settlement import verify_payment, trusted_origin, live_mode

class PaymentTests(unittest.TestCase):
    def setUp(self):
        self.order = dict(sessionId="cs_test_1", id="order", proId="pro", amount=27.50, currency="usd", credits=25, livemode=False)
        self.status = SimpleNamespace(session_id="cs_test_1", status="complete", payment_status="paid", mode="payment", livemode=False, currency="usd", amount_total=2750, metadata={"internalId":"order","proId":"pro"})
    def test_valid(self):
        verify_payment(self.order,self.status,False)
    def test_mismatch(self):
        for key,value in [("amount_total",1),("currency","eur"),("livemode",True),("mode","subscription"),("payment_status","unpaid"),("session_id","other"),("metadata",{})]:
            with self.subTest(key=key):
                old=getattr(self.status,key)
                setattr(self.status,key,value)
                with self.assertRaises(ValueError):
                    verify_payment(self.order,self.status,False)
                setattr(self.status,key,old)
    def test_legacy_order(self):
        del self.order["livemode"]
        with self.assertRaises(ValueError):
            verify_payment(self.order,self.status,False)
    def test_origin(self):
        with patch.dict("os.environ",{"APP_ORIGIN":"https://punchlistings.com"}):
            self.assertEqual(trusted_origin("https://punchlistings.com"),"https://punchlistings.com")
            for origin in ["https://evil.example","https://punchlistings.com.evil.example","https://punchlistings.com/path"]:
                with self.assertRaises(ValueError):
                    trusted_origin(origin)
    def test_mode(self):
        with patch.dict("os.environ",{"STRIPE_MODE":"test"}):
            self.assertFalse(live_mode())
        with patch.dict("os.environ",{"STRIPE_MODE":""}):
            with self.assertRaises(ValueError):
                live_mode()
