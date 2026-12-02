import asyncio
import os
import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import patch
from motor.motor_asyncio import AsyncIOMotorClient
from payment_settlement import settle, ensure_payment_indexes

@unittest.skipUnless(os.getenv("CONFIRM_STAGING")=="true" and os.getenv("STAGING_MONGO_URL"),"explicit isolated staging required")
class SettlementIntegration(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client=AsyncIOMotorClient(os.environ["STAGING_MONGO_URL"])
        self.D=self.client["punchlistings_test_"+uuid.uuid4().hex]
        await ensure_payment_indexes(self.D)
        await self.D.pro_profiles.insert_one(dict(id="p",userId="u",credits=0))
        await self.D.payment_transactions.insert_one(dict(id="o",sessionId="cs_test_fixture",proId="p",userId="u",credits=10,amount=12,currency="usd",livemode=False,paymentStatus="unpaid"))
        self.status=SimpleNamespace(session_id="cs_test_fixture",status="complete",payment_status="paid",mode="payment",livemode=False,currency="usd",amount_total=1200,metadata={"internalId":"o","proId":"p"})
    async def asyncTearDown(self):
        await self.client.drop_database(self.D.name)
        self.client.close()
    async def test_concurrent_settlement(self):
        with patch.dict(os.environ,{"TRANSACTIONAL_EMAIL_ENABLED":"true"}):
            await asyncio.gather(*(settle(self.D,self.status,False) for _ in range(8)))
        self.assertEqual((await self.D.pro_profiles.find_one({"id":"p"}))["credits"],10)
        self.assertEqual(await self.D.credits_transactions.count_documents({}),1)
        self.assertEqual(await self.D.email_outbox.count_documents({}),1)
    async def test_rollback_on_ledger_collision(self):
        await self.D.credits_transactions.insert_one({"_id":"stripe:cs_test_fixture"})
        with self.assertRaises(Exception):
            await settle(self.D,self.status,False)
        self.assertEqual((await self.D.payment_transactions.find_one({}))["paymentStatus"],"unpaid")
        self.assertEqual((await self.D.pro_profiles.find_one({}))["credits"],0)
        self.assertEqual(await self.D.email_outbox.count_documents({}),0)
    async def test_unique_session_index(self):
        from pymongo.errors import DuplicateKeyError
        with self.assertRaises(DuplicateKeyError):
            await self.D.payment_transactions.insert_one({"sessionId":"cs_test_fixture"})
