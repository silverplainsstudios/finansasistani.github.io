from datetime import date
from pathlib import Path
import unittest

from analyzer import analyze_month, convert_currency
from document_parser import extract_text_from_file, parse_document_text
import server


class TestFinanceAndMultilingualReceipts(unittest.TestCase):
    def test_raw_remaining_and_monthly_forecast(self):
        ref_date = date(2026, 12, 12)
        txs = [
            {"title": "Maaş", "amount": 60000, "currency": "TRY", "type": "income", "category": "salary", "recurrence": "fixed", "priority": "essential", "status": "paid", "date": "2026-12-01"},
            {"title": "Kira", "amount": 20000, "currency": "TRY", "type": "expense", "category": "housing", "recurrence": "fixed", "priority": "essential", "status": "paid", "date": "2026-12-02"},
            {"title": "Bekleyen Fatura", "amount": 4000, "currency": "TRY", "type": "expense", "category": "bills", "recurrence": "fixed", "priority": "essential", "status": "pending", "date": "2026-12-20"},
            {"title": "Market", "amount": 4000, "currency": "TRY", "type": "expense", "category": "groceries", "recurrence": "variable", "priority": "essential", "status": "paid", "date": "2026-12-05"},
            {"title": "Restoran", "amount": 2000, "currency": "TRY", "type": "expense", "category": "dining", "recurrence": "variable", "priority": "discretionary", "status": "paid", "date": "2026-12-10"},
        ]
        res = analyze_month(txs, year=2026, month=12, reference_date=ref_date, monthly_savings_goal=5000, base_currency="TRY")
        self.assertEqual(res["raw_remaining"]["raw_remaining_money"], 30000.0)
        self.assertEqual(res["forecast"]["estimated_monthly_expense"], 39500.0)
        self.assertEqual(res["forecast"]["estimated_end_of_month_remaining"], 20500.0)

    def test_multi_currency_conversion_eur_usd_try(self):
        rates = {"TRY": 1.0, "EUR": 40.0, "USD": 35.0}
        ref_date = date(2026, 12, 10)
        txs = [
            {"title": "Gehalt", "amount": 3000, "currency": "EUR", "type": "income", "category": "salary", "recurrence": "fixed", "priority": "essential", "status": "paid", "date": "2026-12-01"},
            {"title": "Miete", "amount": 1000, "currency": "EUR", "type": "expense", "category": "housing", "recurrence": "fixed", "priority": "essential", "status": "paid", "date": "2026-12-02"},
            {"title": "Cloud Tool", "amount": 40, "currency": "USD", "type": "expense", "category": "subscriptions", "recurrence": "fixed", "priority": "discretionary", "status": "pending", "date": "2026-12-22"},
            {"title": "TR Fatura", "amount": 2000, "currency": "TRY", "type": "expense", "category": "bills", "recurrence": "fixed", "priority": "essential", "status": "paid", "date": "2026-12-05"},
        ]
        res_eur = analyze_month(txs, year=2026, month=12, reference_date=ref_date, base_currency="EUR", rates_to_try=rates)
        # 40 USD = 1400 TRY = 35 EUR; 2000 TRY = 50 EUR -> Toplam Gider = 1000 + 35 + 50 = 1085 EUR
        self.assertEqual(res_eur["income"]["total"], 3000.0)
        self.assertEqual(res_eur["expenses"]["committed_total"], 1085.0)
        self.assertEqual(res_eur["raw_remaining"]["raw_remaining_money"], 1915.0)
        self.assertEqual(res_eur["by_original_currency"]["USD"]["expense"], 40.0)

    def test_german_ueberweisungsbeleg_and_kassenbon(self):
        de_slip = """
        Sparkasse KölnBonn - Überweisungsbeleg
        Auftraggeber: Max Mustermann
        Empfänger: Vonovia SE
        IBAN: DE89 3704 0044 0532 0130 00
        Verwendungszweck: Warmmiete Dezember 2026
        Ausführungsdatum: 03.12.2026
        Betrag: 1.150,00 EUR
        """
        parsed = parse_document_text(de_slip, "sparkasse_beleg.pdf")
        self.assertTrue(parsed["ok"])
        self.assertEqual(parsed["detected_language"], "de")
        tx = parsed["transactions"][0]
        self.assertEqual(tx["currency"], "EUR")
        self.assertEqual(tx["amount"], 1150.0)
        self.assertEqual(tx["date"], "2026-12-03")
        self.assertEqual(tx["category"], "housing")
        self.assertEqual(tx["recurrence"], "fixed")
        self.assertIn("Vonovia SE", tx["title"])

    def test_english_invoice_ignores_subtotal_and_vat(self):
        en_inv = """
        INVOICE RECEIPT #9841
        Merchant: Whole Foods Market
        Transaction Date: December 11, 2026
        Subtotal: $120.00
        Sales Tax (VAT): $9.60
        Total Amount Paid: $129.60 USD
        Thank you for shopping with us!
        """
        parsed = parse_document_text(en_inv, "whole_foods_receipt.txt")
        self.assertEqual(parsed["detected_language"], "en")
        tx = parsed["transactions"][0]
        self.assertEqual(tx["currency"], "USD")
        self.assertEqual(tx["amount"], 129.60)
        self.assertEqual(tx["date"], "2026-12-11")
        self.assertEqual(tx["category"], "groceries")

    def test_turkish_fast_dekont(self):
        tr_dekont = """
        FAST İŞLEM DEKONTU
        İşlem Tarihi: 08.12.2026
        Gönderen: Ahmet Yılmaz
        Alıcı: İGDAŞ İstanbul Gaz Dağıtım
        Açıklama: Aralık Doğalgaz Faturası Ödemesi
        İşlem Tutarı: 2.480,75 TL
        """
        parsed = parse_document_text(tr_dekont, "igdas_dekont.pdf")
        self.assertEqual(parsed["detected_language"], "tr")
        tx = parsed["transactions"][0]
        self.assertEqual(tx["currency"], "TRY")
        self.assertEqual(tx["amount"], 2480.75)
        self.assertEqual(tx["date"], "2026-12-08")
        self.assertEqual(tx["category"], "bills")

    def test_german_csv_bank_statement(self):
        csv_text = (
            "Buchungstag;Empfänger;Verwendungszweck;Betrag;Währung\n"
            "01.12.2026;Arbeitgeber GmbH;Gehalt Dezember;3.450,00;EUR\n"
            "04.12.2026;REWE Markt GmbH;Kartenzahlung;-64,30;EUR\n"
            "06.12.2026;Netflix International;Abonnement;-13,99;EUR\n"
        )
        parsed = parse_document_text(csv_text, "kontoauszug.csv")
        self.assertEqual(len(parsed["transactions"]), 3)
        self.assertEqual(parsed["transactions"][0]["type"], "income")
        self.assertEqual(parsed["transactions"][0]["amount"], 3450.0)
        self.assertEqual(parsed["transactions"][1]["category"], "groceries")
        self.assertEqual(parsed["transactions"][2]["category"], "subscriptions")

    def test_pdf_extraction_and_db_migration(self):
        pdf_path = Path("/tmp/test_sparkasse.pdf")
        if pdf_path.exists():
            ext = extract_text_from_file(pdf_path)
            self.assertTrue(ext["ok"])
            parsed = parse_document_text(ext["text"], "test_sparkasse.pdf")
            self.assertEqual(parsed["transactions"][0]["amount"], 1150.0)
            self.assertEqual(parsed["transactions"][0]["currency"], "EUR")

        server.init_db()
        with server.get_conn() as conn:
            txs = server.fetch_all_transactions(conn)
            self.assertGreaterEqual(len(txs), 0)

    def test_pending_variable_expense_is_forecast(self):
        tx = {"amount": 500, "type": "expense", "recurrence": "variable", "status": "pending", "date": "2026-12-20"}
        for ref in (date(2026, 12, 12), date(2027, 1, 5), date(2026, 11, 5)):
            res = analyze_month([tx], 2026, 12, reference_date=ref)
            self.assertEqual(res["forecast"]["estimated_monthly_expense"], 500.0)

    def test_csv_income_sender_and_missing_date(self):
        text = (
            "Buchungstag;Betrag;Währung;Sender;Empfänger;Verwendungszweck\n"
            "01.12.2026;100,00;EUR;Firma GmbH;Ich;Gehalt\n"
            ";-10,00;EUR;Ich;Shop;Kauf\n"
        )
        income, expense = parse_document_text(text, "a.csv")["transactions"]
        self.assertTrue(income["title"].startswith("Firma GmbH"))
        self.assertEqual(income["category"], "salary")
        self.assertEqual(expense["status"], "pending")


if __name__ == "__main__":
    unittest.main()
