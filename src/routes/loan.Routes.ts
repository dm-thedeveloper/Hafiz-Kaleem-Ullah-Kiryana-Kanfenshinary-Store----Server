import { Router } from "express";

import {
  createLoan,
  getAllLoans,
  getLoanById,
  updateLoan,
  deleteLoan,
  makeLoanPayment,
} from "../controller/loan.Controller";

const router = Router();

router.post("/loan", createLoan);
router.get("/loan", getAllLoans);
router.get("/loan/:id", getLoanById);
// Pay Loan
router.post("/loan/:id/pay", makeLoanPayment);
router.put("/loan/:id", updateLoan);
router.delete("/loan/:id", deleteLoan);

export default router;
