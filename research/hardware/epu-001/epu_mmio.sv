// Experimental single-clock register adapter, not AXI/PCIe or a physical driver.
// Request sampled on rising edge when req_valid && req_ready. Read/error combinational.
module epu_mmio(input wire clk,rst,req_valid,req_write,
 input wire [7:0] req_addr,input wire [31:0] req_wdata,
 output wire req_ready,output reg [31:0] req_rdata,output reg req_error);
 reg [31:0] config_word;
 reg [7:0] sample_x;
 reg [127:0] weights;
 reg [4:0] staged;
 reg running,result_valid;
 wire core_ready,core_busy,core_done;
 wire [511:0] core_result;
 assign req_ready=!rst;
 wire accepted=req_valid && req_ready && !req_error;
 wire core_start=accepted && req_write && req_addr==8'h00;
 wire core_push=accepted && req_write && req_addr==8'h24;
 gemv16_narrow core(.clk(clk),.rst(rst),.start(core_start),
  .length(config_word[15:0]),.mask(config_word[31:16]),.valid(core_push),
  .x(sample_x),.weights(weights),.ready(core_ready),.busy(core_busy),.done(core_done),.result(core_result));
 always @* begin
  req_rdata=0;req_error=0;
  if(req_valid && !rst) begin
   if(req_write) begin
    case(req_addr)
     8'h00: if(running || req_wdata!=1 || config_word[15:0]==0 || config_word[31:16]==0) req_error=1;
     8'h08: if(running) req_error=1;
     8'h10: if(!running || !core_ready || req_wdata[31:8]!=0) req_error=1;
     8'h14,8'h18,8'h1c,8'h20: if(!running || !core_ready) req_error=1;
     8'h24: if(!running || !core_ready || staged!=5'h1f || req_wdata!=1) req_error=1;
     default: req_error=1;
    endcase
   end else begin
    case(req_addr)
     8'h04: req_rdata={29'd0,core_ready && running && staged==5'h1f,result_valid,running};
     8'h08: req_rdata=config_word;
     8'h0c: req_rdata=32'h45505531;
     default: begin
      if(req_addr>=8'h40 && req_addr<=8'h7c && req_addr[1:0]==0 && result_valid)
       req_rdata=core_result[8*(req_addr-8'h40)+:32];
      else req_error=1;
     end
    endcase
   end
  end
 end
 always @(posedge clk) begin
  if(rst) begin config_word<=0;sample_x<=0;weights<=0;staged<=0;running<=0;result_valid<=0;end
  else begin
   if(core_done) begin running<=0;result_valid<=1;end
   if(accepted && req_write) begin
    case(req_addr)
     8'h00: begin running<=1;result_valid<=0;staged<=0;end
     8'h08: config_word<=req_wdata;
     8'h10: begin sample_x<=req_wdata[7:0];staged[0]<=1;end
     8'h14: begin weights[31:0]<=req_wdata;staged[1]<=1;end
     8'h18: begin weights[63:32]<=req_wdata;staged[2]<=1;end
     8'h1c: begin weights[95:64]<=req_wdata;staged[3]<=1;end
     8'h20: begin weights[127:96]<=req_wdata;staged[4]<=1;end
     8'h24: staged<=0;
     default: ;
    endcase
   end
  end
 end
endmodule
