import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

// Deploys TaskBounties. No constructor arguments: anyone can post a task, and each poster controls only their own tasks.
export default buildModule("TaskBountiesModule", (m) => {
  const taskBounties = m.contract("TaskBounties");
  return { taskBounties };
});
