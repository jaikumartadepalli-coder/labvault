from datetime import timedelta
import logging
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .audit import record_audit_log
from .models import (
    Asset,
    Category,
    Fine,
    KitComponent,
    Loan,
    Reservation,
    User,
    utcnow,
)
from .security import hash_password, sign_asset_qr_token

logger = logging.getLogger("labvault.seed")


async def seed_database(db: AsyncSession) -> None:
    user_count = (await db.execute(select(func.count(User.id)))).scalar_one()
    if user_count > 0:
        logger.info("Database already seeded (%d users present).", user_count)
        return

    logger.info("Seeding initial LabVault campus data...")
    now = utcnow()

    # 1. Seed Users (1 demo account per role + 1 extra student for waitlist demos)
    student = User(
        email="student@campus.edu",
        full_name="Aarav Sharma",
        campus_id="STU-2026-041",
        role="student",
        department="Electronics & Communication",
        password_hash=hash_password("Student@123"),
    )
    student_two = User(
        email="ananya@campus.edu",
        full_name="Ananya Iyer",
        campus_id="STU-2026-089",
        role="student",
        department="Computer Science & Engineering",
        password_hash=hash_password("Student@123"),
    )
    assistant = User(
        email="assistant@campus.edu",
        full_name="Priya Nair",
        campus_id="LAB-2026-007",
        role="lab_assistant",
        department="Central Robotics & IoT Lab",
        password_hash=hash_password("Assist@123"),
    )
    admin = User(
        email="admin@campus.edu",
        full_name="Dr. Vikram Rao",
        campus_id="ADM-2026-001",
        role="admin",
        department="Deanery of Lab Infrastructure",
        password_hash=hash_password("Admin@123"),
    )
    db.add_all([student, student_two, assistant, admin])
    await db.flush()

    # 2. Seed Categories
    cat_books = Category(
        name="Engineering Textbooks",
        slug="engineering-textbooks",
        description="Core reference textbooks and technical handbooks from the central engineering library.",
        loan_duration_hours=336,  # 14 days
        daily_fine_rate=5.0,
        max_active_loans=4,
    )
    cat_kits = Category(
        name="Electronics & IoT Kits",
        slug="electronics-iot-kits",
        description="Modular microcontroller, embedded systems, and sensor starter kits.",
        loan_duration_hours=48,  # 48 hours
        daily_fine_rate=50.0,
        max_active_loans=2,
    )
    cat_instruments = Category(
        name="Benchtop Instruments",
        slug="benchtop-instruments",
        description="Oscilloscopes, logic analyzers, and precision diagnostic meters.",
        loan_duration_hours=72,  # 72 hours
        daily_fine_rate=100.0,
        max_active_loans=2,
    )
    db.add_all([cat_books, cat_kits, cat_instruments])
    await db.flush()

    # 3. Seed Assets (Composite Hardware Kits, Instruments, Textbooks)
    assets_data = [
        {
            "asset_code": "KIT-IOT-001",
            "name": "IoT Starter Kit (ESP32)",
            "description": "Complete Wi-Fi/BLE embedded prototyping bundle with microcontroller, breadboard, environmental sensor, and wiring.",
            "category_id": cat_kits.id,
            "location": "IoT Lab Rack B-12",
            "serial_number": "SN-ESP32-BATCH26",
            "total_qty": 3,
            "available_qty": 2,
            "is_composite": True,
            "components": [
                ("ESP32 DevKit V1 (38-Pin)", "PART-ESP32-V1", 1, True),
                ("830-Point Solderless Breadboard", "PART-BB-830", 1, True),
                ("DHT11 Temp & Humidity Sensor", "PART-DHT11", 1, True),
                ("Micro-USB Data Cable (1m)", "PART-USB-M01", 1, False),
                ("40-Pin Jumper Wire Bundle", "PART-JMP-40", 1, False),
            ],
        },
        {
            "asset_code": "KIT-RPI5-002",
            "name": "Raspberry Pi 5 AI Vision Kit",
            "description": "8GB Raspberry Pi 5 edge-AI workstation kit with Camera Module 3, official PSU, and pre-flashed OS image.",
            "category_id": cat_kits.id,
            "location": "Robotics Bay A-04",
            "serial_number": "SN-RPI5-8G-2026",
            "total_qty": 2,
            "available_qty": 2,
            "is_composite": True,
            "components": [
                ("Raspberry Pi 5 Model B (8GB)", "PART-RPI5-8G", 1, True),
                ("Official 27W USB-C Power Supply", "PART-PSU-27W", 1, True),
                ("Pi Camera Module 3 (12MP)", "PART-CAM-V3", 1, True),
                ("64GB MicroSD (Bookworm OS)", "PART-SD-64G", 1, True),
                ("Active Cooler & Aluminum Case", "PART-CASE-ALU", 1, False),
            ],
        },
        {
            "asset_code": "INST-OSC-003",
            "name": "Rigol DS1054Z Digital Oscilloscope",
            "description": "4-Channel 50MHz Digital Storage Oscilloscope with 1GSa/s sampling and 4x 150MHz passive probes.",
            "category_id": cat_instruments.id,
            "location": "Analog & Signal Lab Bench 03",
            "serial_number": "DS1ZA261904412",
            "total_qty": 2,
            "available_qty": 1,
            "is_composite": True,
            "components": [
                ("Rigol DS1054Z Main Unit", "PART-DS1054Z", 1, True),
                ("150MHz Passive Probe Set (4x)", "PART-PRB-4X", 4, True),
                ("Grounded AC Power Cord", "PART-PWR-AC", 1, True),
            ],
        },
        {
            "asset_code": "INST-DMM-004",
            "name": "Fluke 87V Industrial Multimeter",
            "description": "True-RMS industrial multimeter with temperature probe, alligator clips, and magnetic hanging strap.",
            "category_id": cat_instruments.id,
            "location": "Electronics Locker C-02",
            "serial_number": "FLK-87V-99104",
            "total_qty": 4,
            "available_qty": 4,
            "is_composite": False,
            "components": [],
        },
        {
            "asset_code": "INST-LGA-005",
            "name": "Saleae Logic Pro 8 Analyzer",
            "description": "8-channel 500MS/s USB 3.0 logic & analog signal analyzer for SPI/I2C/UART protocol debugging.",
            "category_id": cat_instruments.id,
            "location": "Embedded Debug Cabinet D-01",
            "serial_number": "SL-PRO8-7721",
            "total_qty": 1,
            "available_qty": 0,  # Checked out to student_two so FIFO Waitlist can be tested immediately!
            "is_composite": False,
            "components": [],
        },
        {
            "asset_code": "BOOK-DDIA-101",
            "name": "Designing Data-Intensive Applications",
            "description": "Martin Kleppmann (O'Reilly) — The Big Ideas Behind Reliable, Scalable, and Maintainable Systems.",
            "category_id": cat_books.id,
            "location": "Central Library Shelf CS-402",
            "serial_number": "ISBN-9781449373320",
            "total_qty": 5,
            "available_qty": 4,
            "is_composite": False,
            "components": [],
        },
        {
            "asset_code": "BOOK-AOE-102",
            "name": "The Art of Electronics (3rd Edition)",
            "description": "Paul Horowitz & Winfield Hill — Comprehensive analog and digital circuit design reference.",
            "category_id": cat_books.id,
            "location": "Central Library Shelf EE-118",
            "serial_number": "ISBN-9780521809269",
            "total_qty": 3,
            "available_qty": 3,
            "is_composite": False,
            "components": [],
        },
        {
            "asset_code": "BOOK-CLRS-103",
            "name": "Introduction to Algorithms (4th Edition)",
            "description": "Cormen, Leiserson, Rivest, Stein (MIT Press) — Standard graduate & undergraduate algorithms text.",
            "category_id": cat_books.id,
            "location": "Central Library Shelf CS-105",
            "serial_number": "ISBN-9780262046305",
            "total_qty": 4,
            "available_qty": 4,
            "is_composite": False,
            "components": [],
        },
    ]

    created_assets: dict[str, Asset] = {}
    for item in assets_data:
        asset = Asset(
            asset_code=item["asset_code"],
            name=item["name"],
            description=item["description"],
            category_id=item["category_id"],
            location=item["location"],
            serial_number=item["serial_number"],
            total_qty=item["total_qty"],
            available_qty=item["available_qty"],
            maintenance_qty=0,
            is_composite=item["is_composite"],
            is_retired=False,
            asset_qr_token=sign_asset_qr_token(item["asset_code"]),
        )
        db.add(asset)
        await db.flush()
        for comp_name, part_code, qty, is_crit in item["components"]:
            db.add(
                KitComponent(
                    parent_asset_id=asset.id,
                    name=comp_name,
                    part_code=part_code,
                    quantity=qty,
                    is_critical=is_crit,
                )
            )
        created_assets[item["asset_code"]] = asset
        record_audit_log(
            db,
            action="ASSET_CREATED",
            entity_type="asset",
            entity_id=asset.id,
            actor=admin,
            before_snapshot=None,
            after_snapshot={
                "asset_code": asset.asset_code,
                "name": asset.name,
                "total_qty": asset.total_qty,
                "available_qty": asset.available_qty,
            },
        )

    await db.flush()

    # 4. Seed realistic active loans & 1 overdue fine so dashboards look alive immediately
    # Loan 1: Student 1 (Aarav) has an active IoT Starter Kit due in 36 hours
    loan_iot = Loan(
        asset_id=created_assets["KIT-IOT-001"].id,
        user_id=student.id,
        issued_by_id=assistant.id,
        status="ISSUED",
        issued_at=now - timedelta(hours=12),
        due_at=now + timedelta(hours=36),
        checkout_notes="Verified all 5 sub-components intact before issue.",
    )
    # Loan 2: Student 1 (Aarav) has an active overdue Oscilloscope (overdue by 2 days -> ₹200 accrued!)
    loan_osc = Loan(
        asset_id=created_assets["INST-OSC-003"].id,
        user_id=student.id,
        issued_by_id=assistant.id,
        status="ISSUED",
        issued_at=now - timedelta(days=5),
        due_at=now - timedelta(days=2),
        checkout_notes="Issued with 4 calibrated passive probes.",
    )
    # Loan 3: Student 2 (Ananya) holds the only Saleae Logic Pro 8 (so stock = 0 for waitlist testing)
    loan_logic = Loan(
        asset_id=created_assets["INST-LGA-005"].id,
        user_id=student_two.id,
        issued_by_id=assistant.id,
        status="ISSUED",
        issued_at=now - timedelta(hours=20),
        due_at=now + timedelta(hours=52),
        checkout_notes="Senior capstone SPI bus capture.",
    )
    # Loan 4: Returned late book for Student 1 with a Fine record (ready for Waiver Request / Admin Waiver demo)
    loan_book_returned = Loan(
        asset_id=created_assets["BOOK-DDIA-101"].id,
        user_id=student.id,
        issued_by_id=assistant.id,
        returned_to_id=assistant.id,
        status="RETURNED",
        issued_at=now - timedelta(days=19),
        due_at=now - timedelta(days=5),
        returned_at=now - timedelta(days=2),
        checkout_notes="Hardcover in mint condition.",
        return_notes="Returned 3 days past due date.",
    )
    # Active loan on BOOK-DDIA-101 to student_two (explains 4/5 available)
    loan_book_active = Loan(
        asset_id=created_assets["BOOK-DDIA-101"].id,
        user_id=student_two.id,
        issued_by_id=assistant.id,
        status="ISSUED",
        issued_at=now - timedelta(days=2),
        due_at=now + timedelta(days=12),
        checkout_notes="Library desk checkout.",
    )

    db.add_all([loan_iot, loan_osc, loan_logic, loan_book_returned, loan_book_active])
    await db.flush()

    fine_sample = Fine(
        loan_id=loan_book_returned.id,
        user_id=student.id,
        amount=15.0,
        currency="INR",
        reason="Overdue by 3 day(s) @ ₹5.00/day (Designing Data-Intensive Applications)",
        status="WAIVER_REQUESTED",
        waiver_request_reason="Was hospitalized during exam week; medical certificate submitted to library desk.",
    )
    db.add(fine_sample)
    await db.flush()

    # Seed one active reservation for Student 2 on BOOK-CLRS-103? No, keep BOOK-CLRS-103 at 4/4 so numbers match!
    record_audit_log(
        db,
        action="ISSUED",
        entity_type="loan",
        entity_id=loan_iot.id,
        actor=assistant,
        before_snapshot={"available_qty": 3},
        after_snapshot={"available_qty": 2, "borrower": student.campus_id},
        metadata_json={"asset_code": "KIT-IOT-001"},
    )
    record_audit_log(
        db,
        action="ISSUED",
        entity_type="loan",
        entity_id=loan_osc.id,
        actor=assistant,
        before_snapshot={"available_qty": 2},
        after_snapshot={"available_qty": 1, "borrower": student.campus_id},
        metadata_json={"asset_code": "INST-OSC-003"},
    )
    record_audit_log(
        db,
        action="RETURNED",
        entity_type="loan",
        entity_id=loan_book_returned.id,
        actor=assistant,
        before_snapshot={"status": "ISSUED"},
        after_snapshot={"status": "RETURNED", "overdue_days": 3, "fine_inr": 15.0},
        metadata_json={"asset_code": "BOOK-DDIA-101"},
    )

    await db.commit()
    logger.info("Seeded %d assets, 4 users, 3 categories, and sample loans/fines.", len(created_assets))
