// Synthetic Windows kernel Job Object canary only. No external executable,
// host inventory, credentials, networking, arbitrary workload, or installation.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <iostream>
#include <string>
#include <stdexcept>

struct Handle {
  HANDLE h=nullptr;
  explicit Handle(HANDLE value=nullptr):h(value){}
  Handle(const Handle&)=delete;
  Handle& operator=(const Handle&)=delete;
  ~Handle(){if(h&&h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
};
static void require(bool ok,const char* msg){
  if(!ok)throw std::runtime_error(std::string(msg)+": "+std::to_string(GetLastError()));
}
int wmain(int argc,wchar_t** argv){
  // The sole child is this same binary. It does no I/O and has a finite lifetime.
  if(argc==2&&std::wstring(argv[1])==L"--synthetic-child"){Sleep(15000);return 0;}
  if(argc!=1)return 2;
  try{
    constexpr SIZE_T memory=256ull*1024*1024;
    constexpr DWORD flags=JOB_OBJECT_LIMIT_ACTIVE_PROCESS|JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    Handle job(CreateJobObjectW(nullptr,nullptr));
    require(job.h!=nullptr,"create unnamed job");
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION requested{};
    requested.BasicLimitInformation.LimitFlags=flags;
    requested.BasicLimitInformation.ActiveProcessLimit=1;
    requested.JobMemoryLimit=memory;
    require(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&requested,sizeof(requested))!=0,"set limits");
    JOBOBJECT_CPU_RATE_CONTROL_INFORMATION cpu{};
    cpu.ControlFlags=JOB_OBJECT_CPU_RATE_CONTROL_ENABLE|JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP;
    cpu.CpuRate=2500; // 25% of available processor cycles, NOT 250 millicores.
    require(SetInformationJobObject(job.h,JobObjectCpuRateControlInformation,&cpu,sizeof(cpu))!=0,"set cpu cap");
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION measured{};
    require(QueryInformationJobObject(job.h,JobObjectExtendedLimitInformation,&measured,sizeof(measured),nullptr)!=0,"read limits");
    require(measured.BasicLimitInformation.LimitFlags==flags&&
      measured.BasicLimitInformation.ActiveProcessLimit==1&&measured.JobMemoryLimit==memory,"limit mismatch");
    JOBOBJECT_CPU_RATE_CONTROL_INFORMATION measuredCpu{};
    require(QueryInformationJobObject(job.h,JobObjectCpuRateControlInformation,&measuredCpu,sizeof(measuredCpu),nullptr)!=0,"read cpu cap");
    require(measuredCpu.ControlFlags==cpu.ControlFlags&&measuredCpu.CpuRate==cpu.CpuRate,"cpu cap mismatch");
    wchar_t self[32768]{};
    DWORD n=GetModuleFileNameW(nullptr,self,32768);
    require(n>0&&n<32768,"own executable path");
    std::wstring cmd=L"\""+std::wstring(self)+L"\" --synthetic-child";
    STARTUPINFOW si{};si.cb=sizeof(si);
    PROCESS_INFORMATION pi{};
    // No code in the fixed child runs until assignment and membership checks.
    require(CreateProcessW(self,cmd.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED|CREATE_NO_WINDOW,
      nullptr,nullptr,&si,&pi)!=0,"create suspended synthetic child");
    Handle process(pi.hProcess),thread(pi.hThread);
    try{
      require(AssignProcessToJobObject(job.h,process.h)!=0,"assign fixed child");
      BOOL member=FALSE;
      require(IsProcessInJob(process.h,job.h,&member)!=0&&member,"verify membership");
      require(ResumeThread(thread.h)!=static_cast<DWORD>(-1),"resume fixed child");
      require(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT,"child not live");
      JOBOBJECT_BASIC_ACCOUNTING_INFORMATION before{};
      require(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&before,sizeof(before),nullptr)!=0&&before.ActiveProcesses==1,"active job readback");
      require(TerminateJobObject(job.h,77)!=0,"terminate exact owned job");
      require(WaitForSingleObject(process.h,5000)==WAIT_OBJECT_0,"child termination timeout");
      DWORD exitCode=0;
      require(GetExitCodeProcess(process.h,&exitCode)!=0&&exitCode==77,"unexpected child exit");
      // Accounting may lag process exit briefly. Bounded readback, never infer cleanup.
      JOBOBJECT_BASIC_ACCOUNTING_INFORMATION after{};
      bool empty=false;
      for(int i=0;i<50;++i){
        require(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&after,sizeof(after),nullptr)!=0,"post-stop accounting");
        if(after.ActiveProcesses==0){empty=true;break;}
        Sleep(20);
      }
      require(empty,"job remains populated");
      std::cout << R"({"schema":"evercraft.saban.windows-job-canary.v1","synthetic_only":true,"kernel_limits_read_back":true,"cpu_rate_hundredths_percent":2500,"job_commit_limit_bytes":268435456,"active_process_limit":1,"fixed_child_member":true,"fixed_child_exit_confirmed":true,"post_stop_active_processes":0,"resource_enforcement_under_load_proven":false,"descendant_termination_proven":false,"protected_data_isolation_proven":false,"network_isolation_proven":false,"storage_quota_proven":false,"partner_host_attested":false,"execution_authorized":false})" << std::endl;
      return 0;
    }catch(...){
      // Only this exact process handle was created by the canary.
      if(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT){
        TerminateProcess(process.h,78);
        WaitForSingleObject(process.h,5000);
      }
      throw;
    }
  }catch(const std::exception& e){std::cerr<<"CANARY_HOLD: "<<e.what()<<std::endl;return 1;}
}
