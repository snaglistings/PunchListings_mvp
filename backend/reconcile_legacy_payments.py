"""Read-only report; never grant credits or mark legacy orders verified."""
import asyncio
import os
import json
from motor.motor_asyncio import AsyncIOMotorClient

async def main():
    if os.getenv("CONFIRM_STAGING")!="true" or os.getenv("DB_NAME")!="punchlistings_staging":
        raise SystemExit("Explicit staging database confirmation required")
    client=AsyncIOMotorClient(os.environ["STAGING_MONGO_URL"])
    try:
        D=client[os.environ["DB_NAME"]]
        async for order in D.payment_transactions.find({"settlementVersion":{"$ne":1}}):
            sid=order.get("sessionId")
            ledger=await D.credits_transactions.count_documents({"stripeSessionId":sid}) if isinstance(sid,str) and sid else 0
            print(json.dumps({"orderId":str(order.get("id","")),"paymentStatus":order.get("paymentStatus"),"ledgerCount":ledger,"reviewRequired":True}))
    finally:
        client.close()

if __name__=="__main__":
    asyncio.run(main())
